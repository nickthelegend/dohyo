/**
 * Writes deployments/proof.json: every Clash, Rooms and Royale contract event
 * still in Soroban RPC's window (one row per transaction), plus the extra
 * transactions in scripts/proof-extra.json that emit no Agon event (squad vault
 * deploys, for example). `pnpm verify` then checks each hash on Horizon.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { recentEvents } from "../packages/sdk/src/events.ts";

const extraPath = new URL("./proof-extra.json", import.meta.url);
const extra: { label: string; hash: string }[] = existsSync(extraPath) ? JSON.parse(readFileSync(extraPath, "utf8")) : [];

const events = (await recentEvents(1000)).reverse(); // oldest first
const byTx = new Map<string, { label: string; hash: string; ledger: number; at: string }>();
for (const e of events) {
  const row = byTx.get(e.txHash);
  if (row) row.label += `; ${e.text}`;
  else byTx.set(e.txHash, { label: e.text, hash: e.txHash, ledger: e.ledger, at: e.at });
}
const rows = [...byTx.values()];
for (const x of extra) if (!byTx.has(x.hash)) rows.push({ ...x, ledger: 0, at: "" });

writeFileSync(
  new URL("../deployments/proof.json", import.meta.url),
  JSON.stringify({ written: new Date().toISOString(), network: "testnet", transactions: rows }, null, 2) + "\n",
);
console.log(`wrote ${rows.length} transactions (${byTx.size} from contract events, ${rows.length - byTx.size} extra)`);
