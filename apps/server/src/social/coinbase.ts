/**
 * Coinbase's public prices, for the party game's points and for the name of how a fight was won (bouts.ts). No key. Who
 * wins a fight or a room and what it pays is decided by Reflector on chain, and nothing here comes near that.
 */
import type { Minute } from "@dohyo/sdk";

export interface Prices {
  /** The last trade at or before a moment, as Coinbase writes it. Null if it didn't trade in the last hour before it. */
  at(symbol: string, ms: number): Promise<string | null>;
  /** How far the price went from start to end of each of the last 15 minutes. A minute without a trade went nowhere. */
  minutes(symbol: string, now: number): Promise<bigint[]>;
  /** The minutes that begin between two moments (seconds, both included), oldest first. A minute without a trade has none. */
  between(product: string, from: number, to: number): Promise<Minute[]>;
}

/** Prices here have up to ten decimals. */
export const SCALE = 10;
export function units(price: string): bigint {
  const m = /^(\d{1,12})(?:\.(\d{1,10}))?$/.exec(price);
  if (!m) throw new Error(`"${price.slice(0, 20)}" isn't a price`);
  return BigInt(m[1] + (m[2] ?? "").padEnd(SCALE, "0"));
}
/** Without zeros at the end. */
export function decimal(n: bigint): string {
  const s = n.toString().padStart(SCALE + 1, "0");
  return `${s.slice(0, -SCALE)}.${s.slice(-SCALE)}`.replace(/\.?0+$/, "");
}

interface Trade {
  trade_id: number;
  price: string;
  time: string;
}
const PAGES = 4;

/** `ask` gets a path of api.exchange.coinbase.com. Tests give recorded answers. */
export function coinbase(ask: (path: string) => Promise<unknown> = fetchIt): Prices {
  return {
    async at(symbol, ms) {
      let after = "";
      for (let page = 0; page < PAGES; page++) {
        const trades = (await ask(`/products/${symbol}-USD/trades?limit=1000${after}`)) as Trade[];
        if (!Array.isArray(trades)) throw new Error("Coinbase's answer isn't a list of trades");
        const last = trades.find((t) => Date.parse(t.time) <= ms);
        if (last) return Date.parse(last.time) > ms - 3_600_000 ? decimal(units(last.price)) : null;
        if (!trades.length) return null;
        after = `&after=${trades.at(-1)!.trade_id}`;
      }
      return null;
    },
    async minutes(symbol, now) {
      const candles = (await ask(`/products/${symbol}-USD/candles?granularity=60`)) as [number, number, number, number, number, number][];
      if (!Array.isArray(candles)) throw new Error("Coinbase's answer isn't a list of candles");
      // [start, low, high, open, close, volume], newest first. The minute that is still running doesn't count.
      const end = Math.floor(now / 60_000) * 60;
      const moves = Array<bigint>(15).fill(0n);
      for (const [t, , , open, close] of candles) {
        const i = (end - t) / 60 - 1;
        if (i >= 0 && i < 15) moves[i] = abs(units(open.toFixed(SCALE)) - units(close.toFixed(SCALE)));
      }
      return moves;
    },
    async between(product, from, to) {
      const iso = (s: number) => new Date(s * 1000).toISOString();
      const candles = (await ask(`/products/${product}/candles?granularity=60&start=${iso(from)}&end=${iso(to)}`)) as number[][];
      if (!Array.isArray(candles)) throw new Error("Coinbase's answer isn't a list of candles");
      return candles.map(([t, l, h, o, c]) => ({ t, o, h, l, c })).filter((m) => m.t >= from && m.t <= to).sort((a, b) => a.t - b.t);
    },
  };
}
export const abs = (n: bigint) => (n < 0n ? -n : n);

async function fetchIt(path: string): Promise<unknown> {
  const r = await fetch(`https://api.exchange.coinbase.com${path}`, { signal: AbortSignal.timeout(4_000), headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`Coinbase answered ${r.status}`);
  return r.json();
}
