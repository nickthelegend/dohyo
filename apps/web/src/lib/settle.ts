import type { Pt, Race } from "./live";

/** The line brought to the number that counts: the exchange's own average is a few hundredths of a percent off it. */
export function settleLine(pts: Pt[], span: number, score: number): Pt[] {
  const last = pts[pts.length - 1];
  if (!last || last.t <= 0) return [{ t: 0, v: 0 }, { t: span, v: score }];
  return [...pts.filter((p) => p.t < span).map((p) => ({ t: p.t, v: p.v + (score - last.v) * (p.t / span) })), { t: span, v: score }];
}

/** Both lines and the ring share the same interpolation. Gold waits for settlement and the end of the glide. */
export function glide(from: Race, a: number, b: number, fraction: number, paid: boolean) {
  const mix = (v: number | null, end: number) => v === null || fraction >= 1 ? end : v + (end - v) * fraction;
  const aNow = mix(from.aNow, a), bNow = mix(from.bNow, b);
  return {
    ...from, aNow, bNow, final: paid && fraction >= 1,
    a: settleLine(from.a, from.span, aNow),
    b: settleLine(from.b, from.span, bNow),
  };
}

/** No claim about a lead someone never saw, or about an unfinished line. */
export function reversed(race: Race, a: number, b: number) {
  return race.a.at(-1)?.t === race.span && race.b.at(-1)?.t === race.span &&
    race.aNow !== null && race.bNow !== null && (race.aNow - race.bNow) * (a - b) < 0;
}
