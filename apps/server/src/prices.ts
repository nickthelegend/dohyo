/**
 * What three exchanges show for the coins of the Live bout: the best bid and the best ask, as they change, over the
 * public market data that Kraken, OKX and Gate give everybody without a key.
 *
 * A price is the middle between the two, with 14 decimals. It is left out when the line to the exchange has been silent,
 * when that coin's book hasn't moved for two minutes, or when bid and ask are more than half a percent apart. A price that
 * isn't there is never filled in from somewhere else.
 */
import { LIVE_COINS, LIVE_EXCHANGES, type LiveExchange, type Shown } from "@dohyo/sdk";

/** Milliseconds. Every exchange says something at least this often, if only that it is still there. */
const SILENT = 7_000;
const ASK_IF_THERE = 3_000;
/** A book that hasn't moved for so long is more likely a line that hangs than a market that sleeps. */
const STANDS = 120_000;
/** Bid and ask at most so far apart, in hundredths of a percent. */
const WIDEST = 50n;
const LONGEST_WAIT = 30_000;

/** A decimal number as text or as a number, with 14 decimals. Null for anything that isn't a price. */
export function units(x: unknown): bigint | null {
  // The digits as the exchange wrote them. Only what JavaScript would write as 1e-7 is written out.
  const text = typeof x === "number" && /e-/.test(String(x)) ? x.toFixed(14) : String(x ?? "");
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(text);
  if (!m) return null;
  const v = BigInt(m[1]) * 10n ** 14n + BigInt(((m[2] ?? "") + "0".repeat(14)).slice(0, 14));
  return v > 0n ? v : null;
}
/** Halfway between bid and ask, or null if that is no market. */
export function middle(bid: unknown, ask: unknown): bigint | null {
  const [b, a] = [units(bid), units(ask)];
  if (b === null || a === null || a < b || (a - b) * 10_000n > b * WIDEST) return null;
  return (a + b) / 2n;
}

type Quote = { coin: string; bid: unknown; ask: unknown };
interface Venue {
  url: string;
  ask: object[];
  /** Sent now and then, so that a quiet line still answers. */
  ping?: () => string;
  /** Quotes in a message, or null where it has none. Throws on a refusal. */
  read(m: any): Quote[] | null; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const coinOf = (pair: string) => pair.split(/[/_-]/)[0];
export const VENUES: Record<LiveExchange, Venue> = {
  KRAKEN: {
    url: "wss://ws.kraken.com/v2",
    ask: [{ method: "subscribe", params: { channel: "ticker", event_trigger: "bbo", symbol: LIVE_COINS.map((c) => `${c}/USD`) } }],
    read(m) {
      if (m.success === false) throw new Error(String(m.error));
      return m.channel === "ticker" ? m.data.map((t: { symbol: string; bid: number; ask: number }) => ({ coin: coinOf(t.symbol), bid: t.bid, ask: t.ask })) : null;
    },
  },
  OKX: {
    url: "wss://ws.okx.com:8443/ws/v5/public",
    ask: [{ op: "subscribe", args: LIVE_COINS.map((c) => ({ channel: "bbo-tbt", instId: `${c}-USDT` })) }],
    ping: () => "ping",
    read(m) {
      if (m.event === "error") throw new Error(String(m.msg));
      return m.data ? m.data.map((d: { bids: string[][]; asks: string[][] }) => ({ coin: coinOf(m.arg.instId), bid: d.bids[0]?.[0], ask: d.asks[0]?.[0] })) : null;
    },
  },
  GATE: {
    url: "wss://api.gateio.ws/ws/v4/",
    ask: [{ channel: "spot.book_ticker", event: "subscribe", payload: LIVE_COINS.map((c) => `${c}_USDT`) }],
    ping: () => JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: "spot.ping" }),
    read(m) {
      if (m.error) throw new Error(String(m.error.message));
      return m.event === "update" ? [{ coin: coinOf(m.result.s), bid: m.result.b, ask: m.result.a }] : null;
    },
  },
};

/** One exchange, for as long as the server runs. It comes back by itself when the line breaks. */
export class Watch {
  private readonly quotes = new Map<string, { price: bigint | null; at: number }>();
  private socket?: WebSocket;
  private heard = 0;
  private tries = 0;
  private timer?: ReturnType<typeof setInterval>;
  private again?: ReturnType<typeof setTimeout>;
  private stopped = false;
  /** Why it has no prices, in words. */
  trouble?: string = "connecting";
  constructor(readonly name: LiveExchange, private readonly now = () => Date.now(), private readonly say = (text: string) => console.log(`[prices] ${text}`)) {}

  /** Takes in one message. Public so that recorded ones can be put through it. */
  hear(text: string) {
    this.heard = this.now();
    if (text === "pong") return;
    for (const q of VENUES[this.name].read(JSON.parse(text)) ?? []) this.quotes.set(q.coin, { price: middle(q.bid, q.ask), at: this.now() });
    if (this.quotes.size) this.trouble = undefined;
  }

  /** The prices that can be signed at this moment. */
  shown(): Shown {
    const now = this.now(), out: Shown = {};
    if (now - this.heard > SILENT) return out;
    for (const coin of LIVE_COINS) {
      const q = this.quotes.get(coin);
      if (q?.price && now - q.at <= STANDS) out[coin] = q.price;
    }
    return out;
  }

  start() {
    if (this.stopped) return;
    const v = VENUES[this.name];
    const ws = (this.socket = new WebSocket(v.url));
    const began = this.now();
    this.heard = began;
    const end = (why: string) => {
      if (this.socket !== ws) return;
      this.socket = undefined;
      clearInterval(this.timer);
      // Nothing of the old line is ever shown after a break.
      this.quotes.clear();
      this.trouble = why;
      try {
        ws.close();
      } catch {
        /* it is closed already */
      }
      if (this.stopped) return;
      if (this.now() - began > 60_000) this.tries = 0;
      const wait = Math.min(LONGEST_WAIT, 1_000 * 2 ** this.tries++);
      this.say(`${this.name}: ${why}. Again in ${wait / 1000} s`);
      this.again = setTimeout(() => this.start(), wait);
    };
    ws.onopen = () => {
      for (const a of v.ask) ws.send(JSON.stringify(a));
    };
    ws.onmessage = (e) => {
      try {
        if (typeof e.data === "string") this.hear(e.data);
      } catch (err) {
        end(`said ${(err as Error).message.slice(0, 120)}`);
      }
    };
    ws.onerror = () => end("the line broke");
    ws.onclose = (e) => end(`the line was closed (${e.code})`);
    this.timer = setInterval(() => {
      if (this.now() - this.heard > SILENT) return end("went silent");
      if (v.ping && ws.readyState === WebSocket.OPEN) ws.send(v.ping());
    }, ASK_IF_THERE);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.again);
    this.socket?.close();
  }
}
export const watchAll = () => LIVE_EXCHANGES.map((name) => new Watch(name));
