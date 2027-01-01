/**
 * The Live bouts on this server: which are open or racing, a bot's answer, and the finish.
 *
 * The contract keeps no list, so this follows its events and reads every bout they name. A race is finished as soon as the
 * three reporters have signed its last second. Anybody can do that with the signed prices, which are public here; the
 * account used for it has no special rights.
 */
import { Address, rpc, scValToNative, xdr, type Keypair } from "@stellar/stellar-sdk";
import {
  Agon, AgonError, DEPLOYMENT, FIRST_DEPLOY_LEDGER, LIVE, LOST_RACE, cursorLedger, liveToWire, patient, sendWithKeypair, server, statusOf,
  type LiveBout, type Tick,
} from "@dohyo/sdk";

export interface Name {
  a: string;
  n: number;
}
/** What it needs from testnet. */
export interface Chain {
  /** What happened after `cursor`, or in all the time testnet remembers (about a week), oldest first. */
  since(cursor?: string): Promise<{ touched: (Name & { over: boolean })[]; cursor: string }>;
  get(b: Name): Promise<LiveBout>;
  finish(b: Name, first: Tick, last: Tick): Promise<{ hash: string; bout: LiveBout }>;
  callOff(b: Name): Promise<{ hash: string; bout: LiveBout }>;
}
/** What it needs from the reporters. */
export type Ticks = { get(at: number): Tick | undefined };

/** How often it asks for events, in milliseconds: while somebody looks or a bout is on, and otherwise. */
const FAST = 1_500;
const SLOW = 10_000;
/** Nobody has looked for so long: nobody is here. */
const GONE = 60_000;
/** Finished bouts it keeps to show. */
const KEPT = 30;
/** The reporters have signed a second this many milliseconds after it. */
const SIGNED = 250;
/** Payments that fail are repeated after 1 second, then 2, 4, 8 and so on up to this. */
const LONGEST = 60_000;

export const nameOf = (b: Name) => `${b.a}:${b.n}`;

export interface LiveLog {
  at: string;
  bout: string;
  what: string;
  hash?: string;
  /** Seconds from the end of the race to the payment. */
  seconds?: number;
}
/** What a bot went by: its coin had gained this much in the last minute, 1e9 = 100%. */
export interface BotPick {
  bot: string;
  coin: string;
  move: string;
}

export class LiveBouts {
  readonly log: LiveLog[] = [];
  /** False until everything testnet remembers has been read once. */
  ready = false;
  error?: string;
  private readonly bouts = new Map<string, LiveBout>();
  private readonly picks = new Map<string, BotPick>();
  private cursor?: string;
  private reading = false;
  private readAt = 0;
  private seenAt = 0;
  private readonly tries = new Map<string, { failed: number; at: number }>();
  private readonly finishing = new Set<string>();
  private readonly now: () => number;

  constructor(
    private readonly chain: Chain,
    private readonly ticks: Ticks,
    private readonly o: {
      /** A bot may take this open bout. It calls `picks` at once with its coin and what it went by, and `joined` when its stake is in. */
      answer?: (b: LiveBout, picks: (why: BotPick) => void, joined: () => void) => void;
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
    console.log(`[live] ${nameOf(b)} ${what}${hash ? " " + hash : ""}${seconds !== undefined ? ` (${seconds} s after the end)` : ""}`);
  }

  private is(...statuses: string[]) {
    return [...this.bouts.values()].filter((b) => statuses.includes(statusOf(b.status)));
  }
  /** For the page: what can be joined, what is racing, and the last that ended. */
  list() {
    this.seenAt = this.now();
    const by = (key: "opened_at" | "joined_at" | "over_at") => (x: LiveBout, y: LiveBout) => Number(y[key] - x[key]);
    return {
      ready: this.ready,
      error: this.error,
      open: this.is("Open").sort(by("opened_at")).map(liveToWire),
      running: this.is("Matched").sort(by("joined_at")).map(liveToWire),
      over: this.is("Won", "Even", "NoPrice", "TooLate").sort(by("over_at")).slice(0, KEPT).map(liveToWire),
      picks: Object.fromEntries(this.picks),
      log: this.log.slice(0, 20),
    };
  }

  private put(b: LiveBout) {
    this.bouts.set(nameOf(b), b);
    const over = [...this.bouts.values()].filter((x) => !["Open", "Matched"].includes(statusOf(x.status))).sort((x, y) => Number(y.over_at - x.over_at));
    for (const x of over.slice(KEPT)) this.bouts.delete(nameOf(x)), this.picks.delete(nameOf(x));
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
    for (const b of this.is("Open"))
      this.o.answer?.(b, (why) => this.picks.set(nameOf(b), why), () => void this.read(b).catch(() => undefined));
  }

  /** Finishes every race whose last second is signed. One that fails is tried again, later each time. */
  finishDue() {
    const now = this.now();
    for (const b of this.is("Matched")) {
      const key = nameOf(b);
      if (this.finishing.has(key) || now < Number(b.end_ts) * 1000 + SIGNED || now < (this.tries.get(key)?.at ?? 0)) continue;
      this.finishing.add(key);
      void this.finish(b).finally(() => this.finishing.delete(key));
    }
  }

  private async finish(b: LiveBout) {
    const key = nameOf(b);
    const end = Number(b.end_ts);
    const late = this.now() / 1000 >= end + LIVE.tooLate;
    const [first, last] = [this.ticks.get(Number(b.start_ts)), this.ticks.get(end)];
    try {
      if (!late && (!first || !last)) throw new AgonError(`no signed prices of ${[!first && "its first", !last && "its last"].filter(Boolean).join(" and ")} second`, undefined, "NoTicks");
      const { hash, bout } = late ? await this.chain.callOff(b) : await this.chain.finish(b, first!, last!);
      this.tries.delete(key);
      this.put(bout);
      this.note(b, `ended: ${statusOf(bout.status)}`, hash, Math.round(this.now() / 1000 - end));
    } catch (e) {
      const failed = (this.tries.get(key)?.failed ?? 0) + 1;
      const why = (e as Error).message;
      const name = e instanceof AgonError ? e.name_ : undefined;
      // Testnet's newest ledger is a little behind the clock.
      this.tries.set(key, { failed, at: this.now() + (name === "StillRacing" || name === "CallOffTooEarly" ? 1_000 : Math.min(LONGEST, 500 * 2 ** failed)) });
      // Somebody else brought the prices first, one of the two players for example.
      if (why.startsWith(LOST_RACE) || name === "AlreadyOver") await this.read(b).catch(() => undefined);
      else if (failed === 3 || failed % 20 === 0) this.note(b, `isn't finished yet, try ${failed}: ${why.slice(0, 160)}`);
    }
  }

  /** Looks at testnet at the next turn, because something was just sent there. */
  nudge() {
    this.readAt = 0;
    this.seenAt = this.now();
  }

  start(everyMs = 250) {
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
          console.error("[live] couldn't read testnet:", this.error);
        },
      ).finally(() => (this.reading = false));
    };
    tick();
    const t = setInterval(tick, everyMs);
    return () => clearInterval(t);
  }
}

/** What a call to the Live bout's contract does, with the coin that an open or a join picks. Null for a call to any other contract. */
export function liveCall(func: xdr.HostFunction | string): { fn: string; coin?: string } | null {
  const f = typeof func === "string" ? xdr.HostFunction.fromXDR(func, "base64") : func;
  if (f.type !== "hostFunctionTypeInvokeContract" || Address.fromScAddress(f.invokeContract.contractAddress).toString() !== DEPLOYMENT.live) return null;
  const fn = String(f.invokeContract.functionName), at = fn === "open" ? 1 : fn === "join" ? 3 : -1, coin = f.invokeContract.args[at];
  return { fn, coin: coin?.type === "scvSymbol" ? String(scValToNative(coin)) : at < 0 ? undefined : "" };
}

/** Testnet. `kp` pays for the finishes, one at a time so that its sequence numbers never collide. */
export function onTestnet(kp: Keypair): Chain {
  const { live } = new Agon(kp.publicKey());
  // Reading goes over the account every page reads with. `kp` may not exist yet, and never does where the keeper is off.
  const reads = new Agon().live;
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [DEPLOYMENT.live!] }];
  let queue: Promise<unknown> = Promise.resolve();
  const send = (build: () => ReturnType<typeof live.finish>) => {
    const run = queue.then(async () => {
      const { hash, result } = await sendWithKeypair<LiveBout>(live.h, await build(), kp);
      return { hash, bout: result };
    });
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
    finish: (b, first, last) => send(() => live.finish(b.a, b.n, first, last)),
    callOff: (b) => send(() => live.callOff(b.a, b.n)),
  };
}
