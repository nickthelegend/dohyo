import type { Pt } from "./live";

/** The line brought to the number that counts: the exchange's own average is a few hundredths of a percent off it. */
export function settleLine(pts: Pt[], span: number, score: number): Pt[] {
  const last = pts[pts.length - 1];
  if (!last || last.t <= 0) return [{ t: 0, v: 0 }, { t: span, v: score }];
  return [...pts.filter((p) => p.t < span).map((p) => ({ t: p.t, v: p.v + (score - last.v) * (p.t / span) })), { t: span, v: score }];
}
