/**
 * Adds to deployments/proof.json every Dohyo contract event still in Soroban RPC's window (one row per
 * transaction), plus the transactions in scripts/proof-extra.json that emit no Dohyo event. RPC keeps about a
 * week, so rows already in the file stay: this only ever adds. `pnpm verify` then checks each hash on Horizon.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { recentEvents } from "../packages/sdk/src/events.ts";

interface Row {
  label: string;
  hash: string;
  ledger: number;
  at: string;
}
const file = new URL("../deployments/proof.json", import.meta.url);
const extraPath = new URL("./proof-extra.json", import.meta.url);
const old: Row[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).transactions : [];
const extra: { label: string; hash: string }[] = existsSync(extraPath) ? JSON.parse(readFileSync(extraPath, "utf8")) : [];

const fresh = new Map<string, Row>();
for (const e of (await recentEvents(4000, 100_000)).reverse()) {
  const row = fresh.get(e.txHash);
  if (!row) fresh.set(e.txHash, { label: e.text, hash: e.txHash, ledger: e.ledger, at: e.at });
  else if (!row.label.includes(e.text)) row.label += `; ${e.text}`;
}
const known = new Set(old.map((r) => r.hash));
const added = [...fresh.values()].filter((r) => !known.has(r.hash));
for (const r of added) known.add(r.hash);
const more = extra.filter((x) => !known.has(x.hash)).map((x) => ({ ...x, ledger: 0, at: "" }));

const rows = [...old.filter((r) => r.ledger), ...added].sort((a, b) => a.ledger - b.ledger).concat(old.filter((r) => !r.ledger), more);
writeFileSync(file, JSON.stringify({ written: new Date().toISOString(), network: "testnet", transactions: rows }, null, 2) + "\n");
console.log(`${rows.length} transactions: ${old.length} already recorded, ${added.length} from contract events, ${more.length} extra`);
