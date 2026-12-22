/** A coin's trades as a list, and what it was worth at a moment. */
export interface Tick {
  /** Seconds. */
  t: number;
  p: number;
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
