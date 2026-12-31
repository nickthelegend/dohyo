import { RESOLUTION, trailing, type Minute } from "@dohyo/sdk";

/** Coinbase estimate for this round alone. A late keeper must never move the closing bell. */
export function roundLine(rows: readonly Minute[], start: number, now: number) {
  const points: { t: number; v: number }[] = [];
  const open = trailing(rows, start);
  if (!open || now <= start || !rows.some((r) => r.t >= start && r.t < Math.min(start + RESOLUTION, now))) return points;
  const end = Math.min(now, start + RESOLUTION);
  for (let t = start; ; t = Math.min(t + 5, end)) {
    const price = trailing(rows, t);
    if (price) points.push({ t, v: (price / open - 1) * 100 });
    if (t === end) return points;
  }
}
