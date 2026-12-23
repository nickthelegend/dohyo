/**
 * Records six minutes of real trades and the minutes before them from Coinbase's public data, for party.test.ts:
 *   npx tsx apps/server/test/social/record-coinbase.ts
 * Only the last trade of each second is kept. Answers are saved as Coinbase wrote them.
 */
import { writeFileSync } from "node:fs";
import { PARTY_COINS } from "@dohyo/sdk";

const API = "https://api.exchange.coinbase.com";
const get = async (path: string) => {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
const until = Date.now();
const from = until - 6 * 60_000;
const coins: Record<string, { trades: unknown[]; candles: unknown[] }> = {};
for (const symbol of PARTY_COINS) {
  const trades: { trade_id: number; price: string; time: string }[] = [];
  for (let after = ""; ; after = `&after=${trades.at(-1)!.trade_id}`) {
    const page = await get(`/products/${symbol}-USD/trades?limit=1000${after}`);
    trades.push(...page);
    if (!page.length || Date.parse(page.at(-1).time) < from) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  const seconds = new Set<string>();
  const kept = trades.filter((t) => Date.parse(t.time) <= until && !seconds.has(t.time.slice(0, 19)) && seconds.add(t.time.slice(0, 19)));
  const start = kept.findIndex((t) => Date.parse(t.time) < from); // one from before, so that every moment has a last trade
  const candles = await get(`/products/${symbol}-USD/candles?granularity=60&start=${new Date(from - 20 * 60_000).toISOString()}&end=${new Date(until).toISOString()}`);
  coins[symbol] = { trades: kept.slice(0, start + 1).map(({ trade_id, price, time }) => ({ trade_id, price, time })), candles };
  console.log(symbol, trades.length, "trades,", coins[symbol].trades.length, "kept,", candles.length, "minutes");
}
writeFileSync(new URL("./coinbase.json", import.meta.url), JSON.stringify({ from, until, coins }) + "\n");
