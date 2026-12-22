/**
 * Which fights are worth having. Reflector prices some things so coarsely that most rounds end exactly where they began,
 * and a fight on that is a tie: both stakes go back and nobody won. So a choice is offered only when fewer than one in
 * five of the last day's rounds of its length would have tied. The server measures, and refuses what the app doesn't offer.
 */
import { MARKETS, canFight } from "./markets.js";
import { RESOLUTION } from "./network.js";

export const MOST_TIES = 0.2;
/** What the contracts allow, in rounds of five minutes. */
export const FIGHT_ROUNDS = Array.from({ length: 12 }, (_, i) => i + 1);
/** A measurement is made every hour. Older than this it says nothing. */
export const STILL_FOR = 2 * 3_600;

/** One coin's published prices of a day, by the second they are for. */
export type Day = ReadonlyMap<number, bigint>;
export interface Still {
  /** When it was measured, in seconds. */
  at: number;
  /** What tied too often: "XAU:1" is gold up or down over one round, "EUR/XAU:1" one against the other. */
  not: string[];
}

/** The contract's own arithmetic (contracts/shared/oracle.rs), so a tie here is a tie there. */
const score = (start: bigint, end: bigint) => ((end - start) * 1_000_000_000n) / start;
const size = (x: bigint) => (x < 0n ? -x : x);
export const stillKey = (a: string, b: string | null, rounds: number) => `${!b || a === b ? a : [a, b].sort().join("/")}:${rounds}`;

/**
 * The share of ties among all rounds of this length that began and ended inside the day, or null when less than half
 * of them are known. Two different coins tie when they moved equally far, whichever way each side was called.
 */
export function tieShare(a: Day, b: Day | null, rounds: number): number | null {
  const last = Math.max(...a.keys());
  const first = Math.min(...a.keys());
  const long = rounds * RESOLUTION;
  let [ties, known, all] = [0, 0, 0];
  for (let t = first; t + long <= last; t += RESOLUTION) {
    all++;
    const [a0, a1] = [a.get(t), a.get(t + long)];
    const [b0, b1] = b ? [b.get(t), b.get(t + long)] : [1n, 1n];
    if (!a0 || !a1 || !b0 || !b1) continue;
    known++;
    if (size(score(a0, a1)) === (b ? size(score(b0, b1)) : 0n)) ties++;
  }
  return known && known >= all / 2 ? ties / known : null;
}

const isCoin = (s: string) => MARKETS.some((m) => m.symbol === s && m.kind === "coin");

/** Measures every coin alone and every pair, at every length. A coin without enough prices counts as moving, anything else as still. */
export function measure(days: ReadonlyMap<string, Day>, at: number): Still {
  const names = [...days.keys()];
  const not: string[] = [];
  const check = (a: string, b: string | null) => {
    for (const r of FIGHT_ROUNDS) {
      const share = tieShare(days.get(a)!, b ? days.get(b)! : null, r);
      if (share === null ? !isCoin(a) || (b !== null && !isCoin(b)) : share >= MOST_TIES) not.push(stillKey(a, b, r));
    }
  };
  names.forEach((a, i) => (check(a, null), names.slice(i + 1).forEach((b) => check(a, b))));
  return { at, not };
}

/**
 * Whether a fight on `a` (up or down), or on `a` against `b`, is offered at this length. Without a fresh measurement only
 * the coins are. `now` in seconds.
 */
export function moves(still: Still | null | undefined, a: string, b: string | null, rounds: number, now: number): boolean {
  if (!canFight(a) || (b && !canFight(b))) return false;
  if (!still || now - still.at > STILL_FOR || !FIGHT_ROUNDS.includes(rounds)) return isCoin(a) && (!b || isCoin(b));
  return !still.not.includes(stillKey(a, b, rounds));
}
/** The length asked for if it is offered, else the shortest that is, else null: this one hardly moves today. */
export function lengthFor(still: Still | null | undefined, a: string, b: string | null, want: number, from: readonly number[], now: number): number | null {
  const ok = (r: number) => moves(still, a, b, r, now);
  return ok(want) ? want : ([...from].sort((x, y) => x - y).find(ok) ?? null);
}
