import { RESOLUTION } from "./network.js";

export interface Trade {
  id: number;
  /** Exchange time in seconds. */
  t: number;
  p: number;
  size: number;
}

/** Five-minute VWAP in [bell − 300, bell). Adjacent REST pages may overlap.
 * Prefix sums let both lines sample dozens of windows on every redraw. */
export function tape(list: readonly Trade[]) {
  const unique = new Map<number, Trade>();
  for (const trade of list) {
    if (Number.isFinite(trade.t) && Number.isFinite(trade.p * trade.size) && trade.p > 0 && trade.size > 0)
      unique.set(trade.id, trade);
  }
  const trades = [...unique.values()].sort((x, y) => x.t - y.t);
  const value = [0], volume = [0];
  for (const [i, x] of trades.entries()) {
    value.push(value[i] + x.p * x.size);
    volume.push(volume[i] + x.size);
  }
  const before = (at: number) => {
    let lo = 0, hi = trades.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (trades[mid].t < at) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (bell: number) => {
    const i = before(bell - RESOLUTION), j = before(bell);
    const size = volume[j] - volume[i];
    return size > 0 ? (value[j] - value[i]) / size : null;
  };
}
