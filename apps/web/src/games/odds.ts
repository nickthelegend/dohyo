/**
 * How likely a practice round is to come in, from how much the coin has really been moving, treated as a random walk.
 * `phi`, `pTouch` and `pStay` are Clashy's (our own earlier project, MIT; see the README's disclosure table).
 */

/** Standard normal distribution. */
export function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
/** Chance to touch a level `d` (a fraction of the price) away, on one side, within `secs`. */
export const pTouch = (d: number, sigma: number, secs: number) => Math.min(1, 2 * (1 - phi(d / (sigma * Math.sqrt(Math.max(secs, 1))))));
/** Chance to stay inside ±d all the time. */
export function pStay(d: number, sigma: number, secs: number): number {
  const v = sigma * sigma * Math.max(secs, 1);
  let s = 0;
  for (let k = 0; k < 40; k++) {
    const n = 2 * k + 1;
    s += ((k % 2 ? -1 : 1) / n) * Math.exp((-n * n * Math.PI * Math.PI * v) / (8 * d * d));
  }
  return Math.max(0, Math.min(1, (4 / Math.PI) * s));
}
/** The half-width of a zone that holds with this chance. */
export function zoneFor(chance: number, sigma: number, secs: number): number {
  let [lo, hi] = [1e-7, 0.5];
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (pStay(m, sigma, secs) < chance) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/** Chance that the price passes through the band from `a` to `b` (fractions from now) between `t0` and `t1` seconds. */
export function pCell(a: number, b: number, sigma: number, t0: number, t1: number): number {
  const mid = sigma * Math.sqrt(Math.max(0.5, (t0 + t1) / 2));
  // Inside the window the price wanders too, so a cell is hit from a little outside its own edges.
  const reach = 0.8 * sigma * Math.sqrt(t1 - t0);
  return Math.max(0.004, Math.min(0.98, phi((b + reach) / mid) - phi((a - reach) / mid)));
}
/** What a call is worth: ten points for a sure thing, more the less likely it is. */
export const worth = (chance: number, cap = 200) => Math.min(cap, Math.round(10 / Math.max(chance, 0.01)));
