/** The rules of the practice games, as plain functions over real prices. No clock and no screen in here. */
import type { Candle } from "../lib/live";
import { between, priceAt, type Tick } from "./ticks";

type Pts = readonly Tick[];
export type Verdict = "up" | "down" | "same";

/** Where the price stood at the end against the start. */
export function verdict(from: number, to: number): Verdict {
  return to > from ? "up" : to < from ? "down" : "same";
}
/** One quick call. `null` while it runs or when the price didn't move: that round doesn't count. */
export function callOf(pts: Pts, from: number, to: number): Verdict {
  return verdict(priceAt(pts, from) ?? 0, priceAt(pts, to) ?? 0);
}

/* ---- Tap Grid ---- */
export const COL = 4;
export interface Cell {
  col: number;
  row: number;
  worth: number;
  state: "open" | "hit" | "miss";
}
/** The prices a row covers. */
export const rowBand = (base: number, h: number, row: number) => [base * (1 + (row - 0.5) * h), base * (1 + (row + 0.5) * h)] as const;
export const rowOf = (base: number, h: number, p: number) => Math.round((p / base - 1) / h);
/** A cell pays if the price passes through it in its four seconds. A jump across it counts: the price was there. */
export function judgeCell(pts: Pts, c: Cell, base: number, h: number, now: number): Cell["state"] {
  if (c.state !== "open") return c.state;
  const from = c.col * COL;
  if (now < from) return "open";
  const [lo, hi] = rowBand(base, h, c.row);
  const ps = between(pts, from, Math.min(now, from + COL)).map((x) => x.p);
  if (Math.min(...ps) <= hi && Math.max(...ps) >= lo) return "hit";
  return now >= from + COL ? "miss" : "open";
}

/* ---- Draw the Line ---- */
export interface Drawn {
  /** Seconds after the start. */
  t: number;
  p: number;
}
/** Your line's price at a moment. Before its first point and after its last one it runs level. */
export function drawnAt(line: readonly Drawn[], t: number): number {
  if (t <= line[0].t) return line[0].p;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (t <= b.t) return b.t === a.t ? b.p : a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
  }
  return line[line.length - 1].p;
}
/** The share of the time so far that the price spent within `band` (a fraction) of your line. */
export function shareInside(pts: Pts, line: readonly Drawn[], start: number, now: number, secs: number, band: number): number {
  // Five looks a second, counted in whole steps: adding 0.2 up drifts off the second.
  const n = Math.floor(Math.min(secs, now - start) * 5 + 1e-6);
  let inside = 0;
  for (let k = 1; k <= n; k++) {
    const t = k / 5;
    const mine = drawnAt(line, t);
    if (Math.abs((priceAt(pts, start + t) ?? 0) / mine - 1) <= band) inside++;
  }
  return n ? inside / n : 0;
}

/* ---- Candle Call ---- */
/** The candle the trades between two moments make. */
export function candleOf(pts: Pts, from: number, to: number): Candle {
  const ps = between(pts, from, to).map((x) => x.p);
  return { t: from, o: ps[0], h: Math.max(...ps), l: Math.min(...ps), c: ps[ps.length - 1] };
}
/** Body: at least half of the candle's height. `null` when nothing traded at another price. */
export function shapeOf(c: Candle): "body" | "wick" | null {
  return c.h === c.l ? null : Math.abs(c.c - c.o) * 2 >= c.h - c.l ? "body" : "wick";
}

/* ---- Path Pick ---- */
export const pathPoints = (right: number) => [0, 10, 25, 50, 100][right] ?? 0;

/* ---- Rocket ---- */
/** Its height, in usual moves of thirty seconds. */
export const heightOf = (p: number, from: number, sigma: number) => Math.log(p / from) / (sigma * Math.sqrt(30));
/** The fire under it starts below the pad and climbs without a pause. */
export const fireAt = (secs: number) => -0.8 + secs / 25;
/** Points a second: four on the pad's level, more the higher it flies. */
export const rate = (height: number) => 4 * (1 + Math.max(0, height));

/* ---- Safe Zone ---- */
/** The first moment the price left the zone, if it did. */
export function brokeAt(pts: Pts, from: number, to: number, mid: number, half: number): number | null {
  return between(pts, from, to).find((x) => Math.abs(x.p / mid - 1) > half)?.t ?? null;
}

/* ---- streaks ---- */
export const potAfter = (right: number) => (right ? 10 * 2 ** (right - 1) : 0);

/* ---- Mines ---- */
export interface Tile {
  symbol: string;
  change: number;
  mine: boolean;
}
/** Points after `k` safe tiles of `n` with `m` mines. The odds behind them are Clashy's formula. */
export function minePoints(k: number, n: number, m: number): number {
  let x = k ? 10 : 0;
  for (let i = 0; i < k; i++) x *= (n - i) / (n - m - i);
  return Math.round(x);
}
/** Deals a board: the day's worst `m` of `n` coins are the mines. Never with a tie on the edge between mine and safe. */
export function dealMines(all: ReadonlyMap<string, number>, pool: readonly string[], n: number, m: number, random: () => number = Math.random): Tile[] | null {
  const have = pool.filter((s) => all.has(s));
  if (have.length < n) return null;
  for (let i = 0; i < 40; i++) {
    const some = shuffled(have, random).slice(0, n);
    const ranked = [...some].sort((a, b) => all.get(a)! - all.get(b)!);
    if (all.get(ranked[m - 1]) === all.get(ranked[m])) continue;
    const mines = new Set(ranked.slice(0, m));
    return some.map((symbol) => ({ symbol, change: all.get(symbol)!, mine: mines.has(symbol) }));
  }
  return null;
}
export function shuffled<T>(xs: readonly T[], random: () => number = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ---- Coin Race ---- */
/** Who is ahead, best first. Coins level with each other share the better place. */
export function placeOf(moves: readonly number[], i: number): number {
  return 1 + moves.filter((x) => x > moves[i]).length;
}
export const racePoints = (place: number) => [100, 40][place - 1] ?? 0;
