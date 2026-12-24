/**
 * The clock and the lines of a fight that is watched again. Every score on the way comes from the fight's own lines, which
 * end at the numbers the contract settled on, so nothing in here can change how it went.
 */
import type { Pt, Race } from "./live";

/** Seconds: stamping, salt and three claps, and then the whole fight, however long it was. */
export const RITUAL = 4;
export const LONG = 16;

/** What the fight's own clock said, `s` seconds into the replay. A little after the final bell it stays there. */
export function clockAt(s: number, start: number, span: number, long = LONG): number {
  if (s < RITUAL) return start - RITUAL + Math.max(0, s);
  return start + Math.min(1, (s - RITUAL) / long) * span;
}

/** A line's value at any moment between two of its points. */
function valueAt(pts: readonly Pt[], t: number): number {
  const i = pts.findIndex((p) => p.t >= t);
  if (i <= 0) return (i < 0 ? pts[pts.length - 1] : pts[0]).v;
  const [p, q] = [pts[i - 1], pts[i]];
  return p.v + (q.v - p.v) * ((t - p.t) / (q.t - p.t || 1));
}
const upTo = (pts: readonly Pt[], t: number): Pt[] => [...pts.filter((p) => p.t < t), { t, v: valueAt(pts, t) }];

/** The race as it stood `t` seconds after the opening bell. Before that bell there is nothing to see. */
export function raceAt(race: Race, t: number): Race {
  if (t <= 0) return { ...race, a: [], b: [], aNow: null, bNow: null, final: false };
  const [a, b] = [upTo(race.a, Math.min(t, race.span)), upTo(race.b, Math.min(t, race.span))];
  return { ...race, a, b, aNow: a[a.length - 1].v, bNow: b[b.length - 1].v, final: false };
}
/** Both lines from bell to bell, and a contract that has decided. */
export const canWatchAgain = (race: Race) => race.final && race.a.length > 1 && race.b.length > 1;
