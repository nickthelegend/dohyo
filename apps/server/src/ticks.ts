/**
 * The three reporters of the Live bout (docs/LIVE.md). Every second each of them signs what its exchange shows, for the
 * contract that will read it. We run all three, on this server.
 *
 * All three always sign, also when their exchange has nothing: then an empty list. So the contract knows when a report was
 * left out. Nothing is sent to Stellar. The signed prices of the last 70 minutes stay here for everybody, because the
 * contract takes a bout's two seconds for an hour after its end.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { LIVE, LIVE_COINS, LIVE_EXCHANGES, TICKS_EVERY, moveOf, signReport, tickFromWire, tickIsSigned, tickToWire, type LiveExchange, type Reporter, type Tick, type TickWire } from "@dohyo/sdk";
import { watchAll, type Watch } from "./prices.ts";

/** Where the reporters' keys are: one file outside the repository that only its owner can read (scripts/reporter-keys.ts). */
export const REPORTER_KEYS = () => process.env.DOHYO_REPORTER_KEYS || join(homedir(), ".dohyo", "reporters.json");
export type ReporterKeys = Record<LiveExchange, Keypair>;

/** Makes the keys once. Says only the names and the public halves. */
export function makeReporterKeys(file = REPORTER_KEYS()): ReporterKeys {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  try {
    // "wx" makes the file or fails: keys that are there already are never written over.
    writeFileSync(file, JSON.stringify(Object.fromEntries(LIVE_EXCHANGES.map((n) => [n, Keypair.random().secret()]))), { mode: 0o600, flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return readReporterKeys(file)!;
}
/** Null without the file. An unusable one throws, and the message names the file and never what is in it. */
export function readReporterKeys(file = REPORTER_KEYS()): ReporterKeys | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`${file} can't be read.`);
  }
  try {
    const saved = JSON.parse(text) as Record<string, string>;
    return Object.fromEntries(LIVE_EXCHANGES.map((n) => [n, Keypair.fromSecret(saved[n])])) as ReporterKeys;
  } catch {
    throw new Error(`${file} doesn't hold three usable reporter keys.`);
  }
}
/** What the contract is told about them. */
export const publicReporters = (keys: ReporterKeys): Reporter[] => LIVE_EXCHANGES.map((name) => ({ name, key: keys[name].rawPublicKey() }));
/** Whether these are the reporters that the contract listens to. */
export const sameReporters = (a: Reporter[], b: Reporter[]) => a.length === b.length && a.every((r, i) => r.name === b[i].name && Buffer.from(r.key).equals(Buffer.from(b[i].key)));

/** Longer than the contract waits for a bout's prices. */
const KEPT = LIVE.tooLate + 600;
/** So old a newest tick means that there are no live prices. */
const FRESH = 8;
const MOST_LISTENING = 400;
/** The most ticks in one answer: ten minutes. */
const MOST = 600;

export class TickBook {
  private readonly ticks = new Map<number, Tick>();
  private readonly listening = new Set<ServerResponse>();
  private written = 0;
  newest?: Tick;
  /** `file`: where they are kept, so that a server that starts anew can still finish the bouts that were on. */
  constructor(private readonly file?: string, private readonly now = () => Date.now() / 1000) {
    if (!file || !existsSync(file)) return;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      // The last line may be cut off where the server was stopped.
      try {
        const t = tickFromWire(JSON.parse(line) as TickWire);
        if (t.at > this.now() - KEPT) this.put(t);
      } catch {
        continue;
      }
    }
    this.rewrite();
  }
  private put(t: Tick) {
    this.ticks.set(t.at, t);
    if (!this.newest || t.at > this.newest.at) this.newest = t;
  }
  private rewrite() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.new`, [...this.ticks.values()].map((t) => JSON.stringify(tickToWire(t)) + "\n").join(""));
    renameSync(`${this.file}.new`, this.file);
    this.written = this.ticks.size;
  }
  add(t: Tick) {
    if (this.ticks.has(t.at)) return;
    this.put(t);
    for (const at of this.ticks.keys()) if (at <= t.at - KEPT) this.ticks.delete(at);
    const text = JSON.stringify(tickToWire(t));
    if (this.file) {
      appendFileSync(this.file, text + "\n");
      if (++this.written > 2 * (KEPT / TICKS_EVERY)) this.rewrite();
    }
    for (const l of this.listening) l.write(`data: ${text}\n\n`);
  }
  get(at: number) {
    return this.ticks.get(at);
  }
  between(from: number, to: number): Tick[] {
    const out: Tick[] = [];
    for (let at = Math.ceil(from / TICKS_EVERY) * TICKS_EVERY; at <= to && out.length < MOST; at += TICKS_EVERY) {
      const t = this.ticks.get(at);
      if (t) out.push(t);
    }
    return out;
  }
  /** The coins that at least two exchanges have a price for right now. Empty when the newest tick is old. */
  get coins(): string[] {
    const t = this.newest;
    if (!t || this.now() - t.at > FRESH) return [];
    return LIVE_COINS.filter((c) => t.reports.filter((r) => r.prices[c] !== undefined).length > 1);
  }
  /** How far each coin went in the last minute, by the same sum as a race. */
  lastMinute(): { coin: string; move: bigint }[] {
    const now = this.newest;
    if (!now) return [];
    const then = this.between(now.at - 60, now.at)[0];
    return this.coins.flatMap((coin) => {
      const move = moveOf(then, now, coin);
      return move === null ? [] : [{ coin, move }];
    });
  }
  /** Every tick from now on, as server-sent events. */
  stream(res: ServerResponse): boolean {
    if (this.listening.size >= MOST_LISTENING) return false;
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "X-Accel-Buffering": "no" });
    res.write(`retry: 2000\n\n${this.newest ? `data: ${JSON.stringify(tickToWire(this.newest))}\n\n` : ""}`);
    this.listening.add(res);
    res.on("close", () => this.listening.delete(res));
    return true;
  }
}

/** Signs a tick at every full second. Returns how to stop it. */
export function report(contract: string, keys: ReporterKeys, watches: Pick<Watch, "name" | "shown">[], book: Pick<TickBook, "add">, now = () => Date.now()): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const step = TICKS_EVERY * 1000;
  const next = () => {
    const at = (Math.floor(now() / step) + 1) * step;
    timer = setTimeout(() => {
      // A timer may come a little early, and never signs a second that isn't there yet.
      if (now() < at) return void (timer = setTimeout(sign, at - now(), at));
      sign(at);
    }, at - now());
  };
  const sign = (at: number) => {
    // This computer slept or was too busy: what the exchanges show now isn't what they showed then.
    if (now() - at < 500) book.add({ at: at / 1000, reports: watches.map((w, by) => signReport(contract, keys[w.name], by, at / 1000, w.shown())) });
    next();
  };
  next();
  return () => clearTimeout(timer);
}

/** Without the keys a server can't sign. It can copy the signed prices of one that does, and checks every signature. */
export function copyTicks(from: string, contract: string, who: Reporter[], book: TickBook, trouble: (why?: string) => void = () => {}): () => void {
  let stop = false;
  const loop = async () => {
    while (!stop) {
      try {
        const now = Math.floor(Date.now() / 1000);
        const r = await fetch(`${from}?from=${(book.newest?.at ?? now - 90) + 1}`, { signal: AbortSignal.timeout(5_000) });
        if (!r.ok) throw new Error(`answered ${r.status}`);
        for (const w of ((await r.json()) as { ticks: TickWire[] }).ticks) {
          const t = tickFromWire(w);
          if (!tickIsSigned(contract, who, t)) throw new Error("sent a price that no reporter signed");
          book.add(t);
        }
        trouble();
      } catch (e) {
        trouble(`${from} ${(e as Error).message}`);
      }
      await new Promise((done) => setTimeout(done, 1_500));
    }
  };
  void loop();
  return () => void (stop = true);
}

/** The signed prices of the server that is online, for a clone without the keys. */
export const PUBLIC_TICKS = "https://dohyo-api.201-18-198-162.sslip.io/api/live/ticks";

/** Where this server's signed prices come from, for /health and the log. */
export class Prices {
  /** "signs": it has the reporters' keys. "copies": it takes the prices of another server. */
  how?: "signs" | "copies";
  error?: string = "starting";
  private watches: Watch[] = [];
  private readonly stops: (() => void)[] = [];
  constructor(private readonly contract: string, private readonly book: TickBook) {}

  /** `known`: whom the contract listens to. Reading that from testnet may fail, and then it is asked again. */
  async start(known: () => Promise<Reporter[]>, from = process.env.DOHYO_TICKS || PUBLIC_TICKS) {
    for (let attempt = 1; !this.how; attempt++) {
      try {
        const who = await known();
        const keys = readReporterKeys();
        if (keys && !sameReporters(publicReporters(keys), who)) throw new Error(`Setup required: the keys in ${REPORTER_KEYS()} aren't the ones this contract listens to`);
        this.how = keys ? "signs" : "copies";
        this.say(undefined);
        if (!keys) {
          console.log(`[prices] no reporter keys at ${REPORTER_KEYS()}, so this copies the signed prices of ${from}`);
          this.stops.push(copyTicks(from, this.contract, who, this.book, (why) => this.say(why)));
          return;
        }
        this.watches = watchAll();
        for (const w of this.watches) w.start();
        this.stops.push(report(this.contract, keys, this.watches, this.book), ...this.watches.map((w) => () => w.stop()));
      } catch (e) {
        this.say((e as Error).message.slice(0, 200));
        await new Promise((r) => setTimeout(r, Math.min(60_000, 3_000 * attempt)));
      }
    }
  }
  private say(why: string | undefined) {
    if (why && why !== this.error) console.error(`[prices] ${why}`);
    this.error = why;
  }
  stop() {
    for (const s of this.stops) s();
  }
  /** What can be picked now, and what is wrong with an exchange that shows nothing. */
  status() {
    return { how: this.how ?? null, newest: this.book.newest?.at ?? null, coins: this.book.coins.length, error: this.error, exchanges: Object.fromEntries(this.watches.map((w) => [w.name, w.trouble ?? "ok"])) };
  }
}
