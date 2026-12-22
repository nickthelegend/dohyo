/** What the practice games play on: Coinbase's public trades, its past candles and its day's figures. Never invented. */
import { useEffect, useMemo, useState } from "react";
import { candles, listen, product, type Candle } from "../lib/live";
import { onReturn } from "../lib/wake";

export interface Tick {
  /** Seconds. */
  t: number;
  p: number;
}
/** One coin's last minutes, trade by trade. The same object all the time: the board reads it on every frame. */
export interface Trail {
  symbol: string;
  pts: Tick[];
  /** How far it moves in a second, as a fraction of its price: from the last half hour. 0 until known. */
  sigma: number;
  ready: boolean;
  error?: string;
}
const KEEP = 180;
const BEAT = 0.2;
function push(pts: Tick[], x: Tick) {
  const last = pts[pts.length - 1];
  if (last && x.t < last.t) return;
  // BTC trades fifty times a second; five points a second draw the same line.
  if (last && Math.floor(last.t / BEAT) === Math.floor(x.t / BEAT)) last.p = x.p;
  else pts.push(x);
  while (pts.length > 2 && pts[1].t < x.t - KEEP) pts.shift();
}
/** The price at a moment: the last trade before it. */
export function priceAt(pts: readonly Tick[], t: number): number | undefined {
  for (let i = pts.length - 1; i >= 0; i--) if (pts[i].t <= t) return pts[i].p;
  return pts[0]?.p;
}
/** Everything it touched between two moments, the price it came in with included. */
export function between(pts: readonly Tick[], from: number, to: number): Tick[] {
  const first = priceAt(pts, from);
  return [...(first === undefined ? [] : [{ t: from, p: first }]), ...pts.filter((x) => x.t > from && x.t <= to)];
}
export const lastOf = (f: Trail) => f.pts[f.pts.length - 1]?.p ?? 0;

export function sigmaOf(rows: readonly Candle[]): number {
  let [ss, n] = [0, 0];
  for (let i = 1; i < rows.length; i++) {
    const r = Math.log(rows[i].c / rows[i - 1].c);
    ss += r * r;
    n++;
  }
  return n > 8 ? Math.max(Math.sqrt(ss / n / 60), 4e-6) : 0;
}

export function useTrail(symbol: string): Trail {
  const [, redraw] = useState(0);
  const f = useMemo<Trail>(() => ({ symbol, pts: [], sigma: 0, ready: false }), [symbol]);
  useEffect(() => {
    const p = product(symbol);
    if (!p) return;
    let off = false;
    const start = async () => {
      try {
        const now = Date.now() / 1000;
        const [r, rows] = await Promise.all([fetch(`https://api.exchange.coinbase.com/products/${p}/trades?limit=1000`), candles(p, now - 1_860, now)]);
        if (!r.ok) throw new Error(`Coinbase answered ${r.status}`);
        const old = ((await r.json()) as { time: string; price: string }[]).map((x) => ({ t: Date.parse(x.time) / 1000, p: Number(x.price) })).reverse();
        if (off) return;
        const seen = f.pts.splice(0);
        for (const x of old) push(f.pts, x);
        for (const x of seen) push(f.pts, x);
        f.sigma = sigmaOf(rows);
        f.ready = f.sigma > 0 && f.pts.length > 1;
        f.error = f.ready ? undefined : "Too few trades right now";
      } catch (e) {
        f.error = e instanceof Error ? e.message : String(e);
      }
      if (!off) redraw((n) => n + 1);
    };
    void start();
    const stop = listen(p, (t) => push(f.pts, { t: t.at, p: t.price }));
    const back = onReturn(() => void start());
    return () => {
      off = true;
      stop();
      back();
    };
  }, [symbol, f]);
  return f;
}

/** The day's change of every coin on the exchange, in %. One call for all of them. */
export async function dayChanges(): Promise<Map<string, number>> {
  const r = await fetch("https://api.exchange.coinbase.com/products/stats");
  if (!r.ok) throw new Error(`Coinbase answered ${r.status}`);
  const all = (await r.json()) as Record<string, { stats_24hour?: { open?: string; last?: string } }>;
  const out = new Map<string, number>();
  for (const [id, s] of Object.entries(all)) {
    const [o, l] = [Number(s.stats_24hour?.open), Number(s.stats_24hour?.last)];
    if (id.endsWith("-USD") && o > 0 && l > 0) out.set(id.slice(0, -4), (l / o - 1) * 100);
  }
  return out;
}

/** An hour out of the last year, minute by minute, without gaps worth mentioning. */
export async function someHour(symbols: readonly string[]): Promise<{ symbol: string; rows: Candle[] }> {
  for (let i = 0; i < 6; i++) {
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    const from = Math.floor((Date.now() / 1000 - 86_400 * (2 + Math.random() * 360)) / 60) * 60;
    const rows = await candles(product(symbol)!, from, from + 3_540);
    if (rows.length >= 58) return { symbol, rows };
  }
  throw new Error("Coinbase had no full hour to show. Try again.");
}
