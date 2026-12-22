/**
 * What is a bell's price, and how early must a fight close for it to be a fair bet? Reads Reflector's published prices
 * and Coinbase's public candles. Needs no key and signs nothing. `pnpm late-pick`, about a minute.
 *
 * 1. Over Reflector's last ~200 bells: which reading of the exchange agrees with it on who would have won?
 * 2. Over a week of minutes: how often does it win to pick the side that is ahead, k minutes before the opening bell?
 */
import { Agon, JOIN_LEAD, RESOLUTION, priceToNumber } from "../packages/sdk/src/index.ts";

const COINS = ["XLM", "BTC", "ETH", "SOL"];
const now = Math.floor(Date.now() / 1000 / RESOLUTION) * RESOLUTION;
/** [time, low, high, open, close, volume] */
type Row = [number, number, number, number, number, number];

async function minutes(coin: string, from: number, to: number): Promise<Map<number, Row>> {
  const out = new Map<number, Row>();
  for (let end = to; end > from; end -= 300 * 60) {
    const q = new URLSearchParams({ granularity: "60", start: new Date((end - 300 * 60) * 1000).toISOString(), end: new Date((end - 60) * 1000).toISOString() });
    const r = await fetch(`https://api.exchange.coinbase.com/products/${coin}-USD/candles?${q}`, { headers: { "User-Agent": "late-pick" } });
    if (!r.ok) throw new Error(`Coinbase answered ${r.status} for ${coin}`);
    for (const c of (await r.json()) as Row[]) out.set(c[0], c);
    await new Promise((f) => setTimeout(f, 150));
  }
  return out;
}
/** Volume-weighted average price of the minutes in [from, to). */
function vwap(m: Map<number, Row>, from: number, to: number): number | null {
  let v = 0;
  let sum = 0;
  for (let t = from; t < to; t += 60) {
    const c = m.get(t);
    if (!c) continue;
    v += c[5];
    sum += ((c[1] + c[2] + c[4]) / 3) * c[5];
  }
  return v ? sum / v : null;
}
/** The last trade before a moment. */
function spot(m: Map<number, Row>, t: number): number | null {
  for (let k = 60; k <= 300; k += 60) if (m.has(t - k)) return m.get(t - k)![4];
  return null;
}
const pc = (a: number, n: number) => `${((100 * a) / n).toFixed(0)}%`;

console.log("1. Reflector's price at a bell against Coinbase: the same winner in …\n");
console.log("coin  rounds  price at the bell  average of the 5 min before it");
const times = Array.from({ length: 200 }, (_, i) => now - i * RESOLUTION);
const board = await new Agon().oracle.board(0, times);
const week = new Map<string, Map<number, Row>>();
for (const coin of COINS) {
  const m = await minutes(coin, now - 33 * 300 * 60, now);
  week.set(coin, m);
  const said = new Map((board.get(coin) ?? []).map((p) => [Number(p.timestamp), priceToNumber(p.price)]));
  let n = 0;
  let bySpot = 0;
  let byMean = 0;
  for (const [t, p] of said) {
    const next = said.get(t + RESOLUTION);
    const s = [spot(m, t), spot(m, t + RESOLUTION)];
    const a = [vwap(m, t - RESOLUTION, t), vwap(m, t, t + RESOLUTION)];
    if (!next || next === p || !s[0] || !s[1] || !a[0] || !a[1]) continue;
    n++;
    if (Math.sign(s[1] - s[0]) === Math.sign(next - p)) bySpot++;
    if (Math.sign(a[1] - a[0]) === Math.sign(next - p)) byMean++;
  }
  console.log(`${coin.padEnd(5)} ${String(n).padEnd(7)} ${`${bySpot} (${pc(bySpot, n)})`.padEnd(18)} ${byMean} (${pc(byMean, n)})`);
}

console.log("\n2. Picking the side that is ahead, k minutes before the opening bell, wins …\n");
const BEFORE = [0, 60, 120, 180, 240, 300];
console.log(`coin  rounds  ${BEFORE.map((s) => `${s / 60} min`.padEnd(7)).join("")}`);
for (const coin of COINS) {
  const m = week.get(coin)!;
  let rounds = 0;
  const line = BEFORE.map((k) => {
    let n = 0;
    let won = 0;
    for (let start = now - 32 * 300 * 60; start < now - RESOLUTION; start += RESOLUTION) {
      const open = vwap(m, start - RESOLUTION, start);
      const close = vwap(m, start, start + RESOLUTION);
      const price = spot(m, start - k);
      // What is known of the opening price by then; five minutes out, only the bell before it.
      const seen = k < RESOLUTION ? vwap(m, start - RESOLUTION, start - k) : vwap(m, start - k - RESOLUTION, start - k);
      if (!open || !close || !price || !seen || open === close || price === seen) continue;
      n++;
      if (price > seen === close > open) won++;
    }
    rounds = Math.max(rounds, n);
    return pc(won, n).padEnd(7);
  });
  console.log(`${coin.padEnd(5)} ${String(rounds).padEnd(7)} ${line.join("")}`);
}
console.log(`\nSo every corner, seat and bet closes ${JOIN_LEAD / 60} minutes before its opening bell.`);
