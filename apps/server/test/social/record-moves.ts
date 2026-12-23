/**
 * Records what testnet says about some transactions, for the tests that run without a network:
 *   npx tsx test/social/record-moves.ts <hash>...
 * Testnet forgets a transaction after about a week.
 */
import { writeFileSync } from "node:fs";
import { server } from "@dohyo/sdk";

const out: { hash: string; events: string[] }[] = [];
for (const hash of process.argv.slice(2)) {
  const tx = await server.getTransaction(hash);
  if (tx.status !== "SUCCESS") throw new Error(`${hash}: ${tx.status}`);
  out.push({ hash, events: tx.events.contractEventsXdr.flat().map((e) => e.toXDR("base64")) });
}
writeFileSync(new URL("./moves.json", import.meta.url), `[\n${out.map((t) => JSON.stringify(t)).join(",\n")}\n]\n`);
console.log(`${out.length} transactions, ${out.reduce((n, t) => n + t.events.length, 0)} events`);
