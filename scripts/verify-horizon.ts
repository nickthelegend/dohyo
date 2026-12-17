/**
 * One-command proof check: every transaction Agon claims (contract uploads and
 * deploys from deployments/testnet.json, plus the demo's transactions in
 * deployments/proof.json) is looked up on Horizon testnet and must be
 * `successful: true`. Exits 1 if any is missing or failed.
 *
 *   pnpm verify
 */
import { readFileSync, existsSync } from "node:fs";

const HORIZON = "https://horizon-testnet.stellar.org";
const dep = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"));
const proofPath = new URL("../deployments/proof.json", import.meta.url);
const proof: { label: string; hash: string }[] = existsSync(proofPath) ? JSON.parse(readFileSync(proofPath, "utf8")).transactions : [];

const claims: { label: string; hash: string }[] = [];
for (const [name, c] of Object.entries(dep.contracts as Record<string, { uploadTx: string; deployTx: string }>)) {
  claims.push({ label: `${name}: wasm upload`, hash: c.uploadTx }, { label: `${name}: deploy`, hash: c.deployTx });
}
claims.push(...proof);

let bad = 0;
const rows: string[] = [];
for (const c of claims) {
  const res = await fetch(`${HORIZON}/transactions/${c.hash}`);
  if (res.status !== 200) {
    bad++;
    rows.push(`FAIL  ${c.label.padEnd(58)} ${c.hash.slice(0, 12)}…  HTTP ${res.status}`);
    continue;
  }
  const t = (await res.json()) as { successful: boolean; ledger: number; created_at: string };
  if (!t.successful) bad++;
  rows.push(`${t.successful ? "ok  " : "FAIL"}  ${c.label.padEnd(58)} ${c.hash.slice(0, 12)}…  ledger ${t.ledger}  ${t.created_at}`);
}
console.log(rows.join("\n"));
console.log(`\n${claims.length - bad}/${claims.length} transactions verified successful on Horizon testnet`);
process.exit(bad ? 1 : 0);
