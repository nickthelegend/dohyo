/**
 * Records Coinbase's minutes around some of the fights in testnet.json, and Reflector's last day, for bouts.test.ts:
 *   npx tsx apps/server/test/social/record-fights.ts
 * The candles are saved as Coinbase wrote them.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { coinbaseProduct } from "@dohyo/sdk";
import type { ClashFact } from "../../src/social/facts.ts";

const FIGHTS = ["1", "3", "9", "11", "15", "50", "61", "62", "71", "76", "85"];
const chain = JSON.parse(readFileSync(new URL("./testnet.json", import.meta.url), "utf8")) as { kind: string; id: string; value: unknown }[];
const answers: Record<string, unknown> = {};
for (const id of FIGHTS) {
  const c = chain.find((r) => r.kind === "clash" && r.id === id)!.value as ClashFact;
  for (const symbol of new Set([c.a.symbol, c.b.symbol])) {
    const iso = (s: number) => new Date(s * 1000).toISOString();
    const path = `/products/${coinbaseProduct(symbol)}/candles?granularity=60&start=${iso(c.startTs - 300)}&end=${iso(c.startTs + c.rounds * 300 - 60)}`;
    const r = await fetch(`https://api.exchange.coinbase.com${path}`);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    answers[path] = await r.json();
    console.log(`#${id}`, symbol, (answers[path] as unknown[]).length, "minutes");
    await new Promise((ok) => setTimeout(ok, 200));
  }
}
writeFileSync(new URL("./fights.json", import.meta.url), JSON.stringify(answers) + "\n");
