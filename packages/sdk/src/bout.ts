/**
 * What a fight looks like, worked out from its prices alone: how far one side is ahead, how a fight was won, and the
 * card of fifteen. Pure, so the server and every screen say the same. Who won is never decided here: that comes from
 * the contract, and in practice from the last price.
 */
import { RESOLUTION } from "./network.js";
import type { Day } from "./still.js";

/* ---- how far ahead ---- */

/** A gap of `pull` percent is three quarters of the way to the rope. Used when nothing has been measured. */
export const PULL = 0.12;
/** The smallest pull. Below it a hair's breadth would throw the pair across the ring. */
const LEAST_PULL = 0.02;
/** From -1 (b is far ahead) to 1 (a is), for two scores in %. */
export const leadOf = (a: number, b: number, pull = PULL) => Math.tanh((a - b) / pull);

const median = (xs: number[]) => {
  const s = xs.sort((x, y) => x - y);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
/**
 * How far apart two sides usually end, in %: the median over all rounds of this length inside the day. `same` is
 * whether both were called the same way; without `b` it is one coin called both ways. Null when too little is known.
 */
export function pullOf(a: Day, b: Day | null, rounds: number, same: boolean): number | null {
  const long = rounds * RESOLUTION;
  const move = (d: Day, t: number) => {
    const [p, q] = [d.get(t), d.get(t + long)];
    return p && q ? (Number(q - p) / Number(p)) * 100 : null;
  };
  const gaps: number[] = [];
  for (const t of a.keys()) {
    const x = move(a, t);
    const y = b ? move(b, t) : x;
    if (x !== null && y !== null) gaps.push(Math.abs(b && same ? x - y : x + y));
  }
  return gaps.length < 12 ? null : Math.max(LEAST_PULL, median(gaps));
}

/* ---- the way there ---- */

/** One minute of an exchange, with its opening time in seconds. */
export interface Minute {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  /** Base units traded. Older recordings without volume keep their time weights. */
  volume?: number;
}
/** The average price between two moments, from minutes. Null when no minute covers them. */
export function average(rows: readonly Minute[], from: number, to: number): number | null {
  let sum = 0;
  let weight = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const c = rows[i];
    if (c.t >= to) continue;
    if (c.t + 60 <= from) break;
    const s = Math.min(c.t + 60, to) - Math.max(c.t, from);
    const w = (c.volume ?? 1) * (s / 60);
    sum += ((c.o + c.h + c.l + c.c) / 4) * w;
    weight += w;
  }
  return weight ? sum / weight : null;
}
/** What Reflector would publish at `t`, going by one exchange: the average of the five minutes before. */
export const trailing = (rows: readonly Minute[], t: number) => average(rows, t - RESOLUTION, t);

/** The moments a fight is looked at, both bells included. Always the same ones, so every screen reads the same path. */
export const BEATS = 241;
export const pathOf = (lead: (k: number) => number) => Array.from({ length: BEATS }, (_, i) => lead(i / (BEATS - 1)));

export interface Corner {
  rows: readonly Minute[];
  up: boolean;
  /** Its final score in %, from the contract. The path is brought to it. */
  score: number;
}
/** The path of a real fight between its bells, or null when the minutes don't cover it. */
export function fightPath(a: Corner, b: Corner, start: number, end: number, pull = PULL): number[] | null {
  const line = ({ rows, up, score }: Corner) => {
    const base = trailing(rows, start);
    const last = trailing(rows, end);
    if (!base || !last) return null;
    const move = (v: number) => (v / base - 1) * 100 * (up ? 1 : -1);
    const off = score - move(last);
    return (k: number) => {
      const v = trailing(rows, start + (end - start) * k);
      return v === null ? null : move(v) + off * k;
    };
  };
  const [la, lb] = [line(a), line(b)];
  if (!la || !lb) return null;
  let whole = true;
  const path = pathOf((k) => {
    const [x, y] = [la(k), lb(k)];
    if (x === null || y === null) return (whole = false), 0;
    return leadOf(x, y, pull);
  });
  return whole ? path : null;
}

/* ---- how it was won ---- */

/** Six real techniques of sumo, plain words first. */
export const TECHNIQUES = [
  { id: "oshidashi", en: "Pushed out", ja: "Oshidashi" },
  { id: "oshitaoshi", en: "Flattened", ja: "Oshitaoshi" },
  { id: "utchari", en: "Turned at the edge", ja: "Utchari" },
  { id: "yorikiri", en: "Ground them down", ja: "Yorikiri" },
  { id: "hatakikomi", en: "Slapped down", ja: "Hatakikomi" },
  { id: "monoii", en: "By a hair", ja: "Mono-ii" },
] as const;
export type TechniqueId = (typeof TECHNIQUES)[number]["id"];
export type Technique = (typeof TECHNIQUES)[number];
export const techniqueBy = (id: string): Technique | undefined => TECHNIQUES.find((t) => t.id === id);

/** How a fight was won, read from the path of the lead alone. */
export function technique(path: readonly number[], winner: "a" | "b"): TechniqueId {
  const p = winner === "a" ? path : path.map((v) => -v);
  const n = p.length;
  const from = (k: number) => p.slice(Math.floor((n - 1) * k));
  // More than halfway out in the second half, and still won.
  if (Math.min(...from(0.45)) < -0.4) return "utchari";
  // Behind when the clappers started.
  if (Math.min(...from(0.88)) < 0) return "hatakikomi";
  if (p[n - 1] < 0.18) return "monoii";
  // Behind for a quarter of the time or longer, and worked their way back.
  if (p.filter((v) => v < -0.03).length >= n / 4) return "yorikiri";
  if (p[n - 1] > 0.75 && Math.min(...from(0.1)) > 0.05) return "oshitaoshi";
  return "oshidashi";
}

/* ---- the card ---- */

/** Fifteen bouts make a tournament, and eight wins a winning one: that is sumo's own rule. */
export const CARD = 15;
export const MOVE_UP = 8;
export interface Tournament {
  /** Won or lost, oldest first. At most fifteen. */
  bouts: boolean[];
  wins: number;
  losses: number;
  /** Places still free. */
  left: number;
  /** Eight or more. */
  up: boolean;
}
/** The tournament somebody is in: their fights of the season, oldest first, fifteen to a card. A full one stays until the next fight. */
export function cardOf(won: readonly boolean[]): Tournament {
  const from = won.length ? Math.floor((won.length - 1) / CARD) * CARD : 0;
  const bouts = won.slice(from);
  const wins = bouts.filter(Boolean).length;
  return { bouts, wins, losses: bouts.length - wins, left: CARD - bouts.length, up: wins >= MOVE_UP };
}
