/**
 * The quick bouts on this server: which are open or running, a bot's answer, and the finish.
 *
 * The contract keeps no list, so this follows its events and reads every bout they name. A bout is finished as soon as
 * drand has published its number. Anybody can do that, and the page does it by itself when this server is silent; the
 * account used here has no special rights. It isn't the keeper's: a payment shouldn't wait behind the keeper's other work.
 */
import { Contract, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr, type Keypair } from "@stellar/stellar-sdk";
import {
  Agon, AgonError, DEPLOYMENT, FIRST_DEPLOY_LEDGER, INCLUSION_FEE, LOST_RACE, TESTNET, cursorLedger, explain, fetchRound, numberAt, patient, pay, sendWithKeypair, server, statusOf, toWire,
  uncompressG1,
  type QuickBout,
} from "@dohyo/sdk";

export interface Name {
  a: string;
  n: number;
}
/** What it needs from testnet and drand. */
export interface Chain {
  /** What happened after `cursor`, or in all the time testnet remembers (about a week), oldest first. */
  since(cursor?: string): Promise<{ touched: (Name & { over: boolean })[]; cursor: string }>;
  get(b: Name): Promise<QuickBout>;
  /** drand's signature for a round. Throws while there is none. */
  signature(round: number): Promise<Uint8Array>;
  finish(b: Name, signature?: Uint8Array): Promise<{ hash: string; bout: QuickBout }>;
  /** Puts a round on the beacon by itself. */
  bring(round: number, signature: Uint8Array): Promise<string>;
}

/** An hour without the number, and the contract gives both stakes back (NUMBER_LATE there). */
const NUMBER_LATE = 3_600;
/** drand's rounds are there 0.2 to 0.4 seconds after their time (docs/QUICK.md). */
const DRAND_TAKES = 500;
/** How often it asks for events, in milliseconds: while somebody looks or a bout is on, and otherwise. */
const FAST = 2_000;
const SLOW = 10_000;
/** Nobody has looked for so long: nobody is here. */
const GONE = 60_000;
/** Finished bouts it keeps to show. */
const KEPT = 30;
/** A number that isn't there yet is asked for again after so many milliseconds. */
const ASK_AGAIN = 3_000;
/**
 * Payments that fail are repeated after 2 seconds, then 4, 8 and so on up to this. A late price can still come in the
 * last minutes of the hour the contract waits for it (PricePending), and after that hour both stakes go back.
 */
const LONGEST = 120_000;

export const nameOf = (b: Name) => `${b.a}:${b.n}`;

export interface QuickLog {
  at: string;
  bout: string;
  what: string;
  hash?: string;
  /** Seconds from the join to the payment. */
  seconds?: number;
}

export class QuickBouts {
  readonly log: QuickLog[] = [];
  /** False until everything testnet remembers has been read once. */
  ready = false;
  error?: string;
  private readonly bouts = new Map<string, QuickBout>();
  private cursor?: string;
  private reading = false;
  private readAt = 0;
  private seenAt = 0;
  private readonly tries = new Map<string, { failed: number; asked: number; at: number; brought?: boolean }>();
  private readonly finishing = new Set<string>();
  private readonly now: () => number;

  constructor(
    private readonly chain: Chain,
    private readonly o: {
      /** A bot may take this open bout. It calls `joined` when its stake is in. */
      answer?: (b: QuickBout, joined: () => void) => void;
      /** False where another server does it. */
      finishes?: boolean;
      now?: () => number;
    } = {},
  ) {
    this.now = o.now ?? (() => Date.now());
  }

  private note(b: Name, what: string, hash?: string, seconds?: number) {
    this.log.unshift({ at: new Date(this.now()).toISOString(), bout: nameOf(b), what, hash, seconds });
    this.log.length = Math.min(this.log.length, 100);
    console.log(`[quick] ${nameOf(b)} ${what}${hash ? " " + hash : ""}${seconds !== undefined ? ` (${seconds} s after the join)` : ""}`);
  }

  private is(...statuses: string[]) {
    return [...this.bouts.values()].filter((b) => statuses.includes(statusOf(b.status)));
  }
  /** For the page: what can be joined, what is being fought, and the last that ended. */
  list() {
    this.seenAt = this.now();
    const by = (key: "opened_at" | "joined_at" | "over_at") => (x: QuickBout, y: QuickBout) => Number(y[key] - x[key]);
    return {
      ready: this.ready,
      error: this.error,
      open: this.is("Open").sort(by("opened_at")).map(toWire),
      running: this.is("Matched").sort(by("joined_at")).map(toWire),
      over: this.is("Won", "Even", "NoPrice", "NoNumber", "TooLate").sort(by("over_at")).slice(0, KEPT).map(toWire),
      log: this.log.slice(0, 20),
    };
  }

  private put(b: QuickBout) {
    this.bouts.set(nameOf(b), b);
    const over = [...this.bouts.values()].filter((x) => !["Open", "Matched"].includes(statusOf(x.status))).sort((x, y) => Number(y.over_at - x.over_at));
    for (const x of over.slice(KEPT)) this.bouts.delete(nameOf(x));
  }
  /** Reads one bout again. */
  async read(b: Name) {
    this.put(await this.chain.get(b));
  }

  /** Reads what happened since the last time, then lets a bot look at what is open. */
  async follow() {
    const { touched, cursor } = await this.chain.since(this.cursor);
    // One read for each, however often it is named. After a long pause only the newest of those that are over.
    const last = new Map<string, (typeof touched)[number]>();
    for (const t of touched) {
      last.delete(nameOf(t));
      last.set(nameOf(t), t);
    }
    const old = new Set([...last.values()].filter((t) => t.over).slice(0, -KEPT));
    for (const [key, t] of last) {
      if (old.has(t)) this.bouts.delete(key);
      else await this.read(t);
    }
    // Only now: if a read failed, the same events are asked for again.
    this.cursor = cursor;
    this.ready = true;
    for (const b of this.is("Open")) this.o.answer?.(b, () => void this.read(b).catch(() => undefined));
  }

  /** Finishes every bout whose number is out. One that fails is tried again, later each time. */
  finishDue() {
    const now = this.now();
    for (const b of this.is("Matched")) {
      const key = nameOf(b);
      if (this.finishing.has(key) || now < numberAt(b) * 1000 + DRAND_TAKES || now < (this.tries.get(key)?.at ?? 0)) continue;
      this.finishing.add(key);
      void this.finish(b).finally(() => this.finishing.delete(key));
    }
  }

  private async finish(b: QuickBout) {
    const key = nameOf(b);
    const late = this.now() >= (Number(b.joined_at) + NUMBER_LATE) * 1000;
    // After an hour the contract also ends it without the number, if drand really gave none.
    const signature = await this.chain.signature(Number(b.draw_round)).catch((e: Error) => e);
    try {
      if (signature instanceof Error && !late) {
        const asked = (this.tries.get(key)?.asked ?? 0) + 1;
        this.tries.set(key, { ...this.tries.get(key), failed: 0, asked, at: this.now() + ASK_AGAIN });
        if (asked === 10) this.note(b, `waits for drand: ${signature.message.slice(0, 160)}`);
        return;
      }
      const { hash, bout } = await this.chain.finish(b, signature instanceof Error ? undefined : signature);
      this.tries.delete(key);
      this.put(bout);
      this.note(b, `ended: ${statusOf(bout.status)}`, hash, Math.round(this.now() / 1000 - Number(b.joined_at)));
    } catch (e) {
      const failed = (this.tries.get(key)?.failed ?? 0) + 1;
      this.tries.set(key, { ...this.tries.get(key), failed, asked: 0, at: this.now() + Math.min(LONGEST, 1_000 * 2 ** failed) });
      const why = (e as Error).message;
      const lost = why.startsWith(LOST_RACE) || (e instanceof AgonError && e.name_ === "AlreadyOver");
      // Somebody else brought the number first, one of the two players for example.
      if (lost) await this.read(b).catch(() => undefined);
      else if (e instanceof AgonError && e.name_ === "PricePending" && !(signature instanceof Error)) await this.bring(b, signature);
      else if (failed > 2) this.note(b, `isn't finished yet, try ${failed}: ${why.slice(0, 160)}`);
    }
  }

  /**
   * A price is late. The finish that found that out changed nothing, so the number it brought isn't on the beacon either.
   * If the price then comes just before the hour is over, a loser could call first, without the number, and get the stake
   * back. With the number there, that call pays the winner.
   */
  private async bring(b: QuickBout, signature: Uint8Array) {
    const last = this.tries.get(nameOf(b));
    if (!last || last.brought) return;
    try {
      const hash = await this.chain.bring(Number(b.draw_round), signature);
      last.brought = true;
      this.note(b, "waits for a late price, its number is on the beacon", hash);
    } catch (e) {
      this.note(b, `waits for a late price, and its number isn't on the beacon yet: ${(e as Error).message.slice(0, 160)}`);
    }
  }

  start(everyMs = 500) {
    const tick = () => {
      if (this.o.finishes !== false) this.finishDue();
      const busy = this.now() - this.seenAt < GONE || this.is("Matched").length > 0;
      if (this.reading || this.now() - this.readAt < (busy ? FAST : SLOW)) return;
      this.reading = true;
      this.readAt = this.now();
      this.follow().then(
        () => (this.error = undefined),
        (e) => {
          this.error = (e as Error).message.slice(0, 200);
          console.error("[quick] couldn't read testnet:", this.error);
        },
      ).finally(() => (this.reading = false));
    };
    tick();
    const t = setInterval(tick, everyMs);
    return () => clearInterval(t);
  }
}

/** Testnet and drand. `kp` pays for the finishes, one at a time so that its sequence numbers never collide. */
export function onTestnet(kp: Keypair): Chain {
  const { quick } = new Agon(kp.publicKey());
  // Reading goes over the account every page reads with. `kp` may not exist yet, and never does where the keeper is off.
  const reads = new Agon().quick;
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [DEPLOYMENT.quick!] }];
  let queue: Promise<unknown> = Promise.resolve();
  const inLine = <T>(job: () => Promise<T>) => {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  };
  const oldest = async () => {
    const [{ oldestLedger }, { sequence }] = await Promise.all([patient(() => server.getHealth()), patient(() => server.getLatestLedger())]);
    return server.getEvents({ startLedger: Math.min(Math.max(FIRST_DEPLOY_LEDGER, oldestLedger + 1), sequence), filters, limit: 200 });
  };
  return {
    async since(cursor) {
      const { sequence } = await patient(() => server.getLatestLedger());
      // Down for longer than testnet keeps events: from the oldest it has.
      let page = await patient(() => (cursor ? server.getEvents({ cursor, filters, limit: 200 }) : oldest())).catch((e) => {
        if (!cursor || !/cursor|ledger range|startLedger/i.test(JSON.stringify(e) + (e as Error).message)) throw e;
        return oldest();
      });
      const touched: (Name & { over: boolean })[] = [];
      for (;;) {
        for (const e of page.events) touched.push({ a: scValToNative(e.topic[2]) as string, n: Number((scValToNative(e.value) as { n: number }).n), over: ["over", "back"].includes(String(scValToNative(e.topic[1]))) });
        // An answer covers a bounded stretch of ledgers, so a quiet week takes some more.
        if (cursorLedger(page.cursor) >= sequence - 1) return { touched, cursor: page.cursor };
        const at = page.cursor;
        page = await patient(() => server.getEvents({ cursor: at, filters, limit: 200 }));
      }
    },
    get: (b) => reads.get(b.a, b.n),
    signature: async (round) => uncompressG1((await fetchRound(round)).signature),
    finish: (b, signature) =>
      inLine(async () => {
        const { hash, result } = await sendWithKeypair<QuickBout>(quick.h, await quick.finish(b.a, b.n, signature), kp);
        return { hash, bout: result };
      }),
    bring: (round, signature) =>
      inLine(async () => {
        const call = new Contract(TESTNET.beacon).call("submit", nativeToScVal(round, { type: "u64" }), xdr.ScVal.scvBytes(Buffer.from(signature)));
        const { hash, got } = await pay(server, kp, async () => {
          const tx = new TransactionBuilder(await patient(() => server.getAccount(kp.publicKey())), { fee: String(INCLUSION_FEE), networkPassphrase: TESTNET.passphrase }).addOperation(call).setTimeout(120).build();
          const sim = await patient(() => server.simulateTransaction(tx));
          if (rpc.Api.isSimulationError(sim)) throw explain(sim.error, {});
          return { tx, sim: sim as rpc.Api.SimulateTransactionSuccessResponse };
        });
        if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new AgonError(`the beacon didn't take round ${round} (${got.status} ${hash})`);
        return hash;
      }),
  };
}
