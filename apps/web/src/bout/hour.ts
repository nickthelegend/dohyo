/**
 * The hour a practice bout is fought over: sixty real minutes of two coins from the last year, played in half a minute.
 * Everything here is worked out from the exchange's closes, so a bout can be told again from its hour alone.
 */
import { leadOf, pathOf, type Minute } from "@dohyo/sdk";
import type { Pt } from "../lib/live";

export const MINUTES = 60;
export interface Hour {
  /** The opening bell, in seconds. */
  start: number;
  a: Past;
  b: Past;
  /** The gap, in %, that is three quarters of the way to the rope: what an hour as lively as the one before would end with. */
  pull: number;
}
export interface Past {
  symbol: string;
  /** The hour before the bell, up to and including the price at the bell. */
  before: number[];
  /** The hour of the bout: 61 prices, the first one at the opening bell and the last at the final one. */
  hour: number[];
}

/** The price at the end of each minute from `from` to `to`, both included. A minute without a trade keeps the last price. */
export function closes(rows: readonly Minute[], from: number, to: number): number[] | null {
  const by = new Map(rows.map((r) => [r.t + 60, r.c]));
  const out: number[] = [];
  let gaps = 0;
  for (let t = from; t <= to; t += 60) {
    const p = by.get(t);
    if (p === undefined) gaps++;
    const v = p ?? out[out.length - 1];
    if (v === undefined) return null;
    out.push(v);
  }
  return gaps > 3 ? null : out;
}
/** Half of all hours this lively end further apart than this. */
export function pullFrom(a: number[], b: number[], same: boolean): number {
  const step = (xs: number[], i: number) => (xs[i] / xs[i - 1] - 1) * 100;
  let sum = 0;
  for (let i = 1; i < a.length; i++) sum += (same ? step(a, i) - step(b, i) : step(a, i) + step(b, i)) ** 2;
  return Math.max(0.02, 0.6745 * Math.sqrt((sum / (a.length - 1)) * MINUTES));
}
/** Two coins over one hour. Null when the exchange has a hole in it. */
export function hourOf(a: { symbol: string; rows: readonly Minute[] }, b: { symbol: string; rows: readonly Minute[] }, start: number): Omit<Hour, "pull"> | null {
  const past = ({ symbol, rows }: typeof a): Past | null => {
    const all = closes(rows, start - 3_600, start + 3_600);
    return all && { symbol, before: all.slice(0, MINUTES + 1), hour: all.slice(MINUTES) };
  };
  const [x, y] = [past(a), past(b)];
  return x && y && { start, a: x, b: y };
}
/** Some hour out of the last year: real, and nobody knows it by heart. `load` asks the exchange for a coin's minutes. */
export async function someHour(a: string, b: string, load: (symbol: string, from: number, to: number) => Promise<Minute[]>): Promise<Omit<Hour, "pull">> {
  for (let i = 0; i < 5; i++) {
    const start = Math.floor((Date.now() / 1000 - 86_400 * (2 + Math.random() * 360)) / 900) * 900;
    const [ra, rb] = await Promise.all([a, b].map((s) => load(s, start - 3_660, start + 3_600)));
    const h = hourOf({ symbol: a, rows: ra }, { symbol: b, rows: rb }, start);
    if (h) return h;
  }
  throw new Error("Coinbase had no full hour to show. Try again.");
}

/** The move in % since the bell, flipped for Down. Between two closes it runs from one to the other. */
export function moveAt(hour: number[], up: boolean, k: number): number {
  const x = Math.min(MINUTES, Math.max(0, k * MINUTES));
  const i = Math.min(MINUTES - 1, Math.floor(x));
  const f = x - i;
  const p = hour[i] + (hour[i + 1] - hour[i]) * f * f * (3 - 2 * f);
  return (p / hour[0] - 1) * 100 * (up ? 1 : -1);
}
/** The line up to the moment `k`, one point a minute and one for now. */
export function lineAt(hour: number[], up: boolean, k: number): Pt[] {
  const at = Math.min(1, k) * MINUTES;
  const out: Pt[] = [];
  for (let i = 0; i < at; i++) out.push({ t: i * 60, v: moveAt(hour, up, i / MINUTES) });
  out.push({ t: at * 60, v: moveAt(hour, up, at / MINUTES) });
  return out;
}
export interface Tale {
  lead(k: number): number;
  /** Always the same moments, never the frames somebody saw: the technique is the same on every screen. */
  path: number[];
  /** Null when both ended exactly level. */
  winner: "a" | "b" | null;
}
export function taleOf(h: Hour, up: { a: boolean; b: boolean }): Tale {
  const gap = (k: number) => moveAt(h.a.hour, up.a, k) - moveAt(h.b.hour, up.b, k);
  const lead = (k: number) => leadOf(gap(k), 0, h.pull);
  const end = gap(1);
  return { lead, path: pathOf(lead), winner: end === 0 ? null : end > 0 ? "a" : "b" };
}
