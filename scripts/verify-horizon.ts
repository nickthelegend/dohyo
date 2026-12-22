/**
 * One-command proof check: every transaction Agon claims (contract uploads and
 * deploys from deployments/testnet.json, every transaction in
 * deployments/proof.json, the season payout proof and the storage payments) is looked up on Horizon testnet and must be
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
const seasonPath = new URL("../deployments/season-proof.json", import.meta.url);
if (existsSync(seasonPath)) {
  const p = JSON.parse(readFileSync(seasonPath, "utf8")) as { steps: { label: string; hash: string }[] };
  claims.push(...p.steps.map((x) => ({ label: `Season proof: ${x.label}`, hash: x.hash })));
}
const storagePath = new URL("../deployments/storage.json", import.meta.url);
if (existsSync(storagePath)) {
  const p = JSON.parse(readFileSync(storagePath, "utf8")) as { transactions: { name: string; hash: string }[] };
  claims.push(...p.transactions.map((x) => ({ label: `Storage rent: ${x.name}`, hash: x.hash })));
}

let bad = 0;
const rows: string[] = [];
for (const c of claims) {
  let res = await fetch(`${HORIZON}/transactions/${c.hash}`);
  // Horizon limits how fast one address may ask.
  for (let i = 0; res.status === 429 && i < 6; i++) {
    await new Promise((r) => setTimeout(r, 5_000));
    res = await fetch(`${HORIZON}/transactions/${c.hash}`);
  }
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
