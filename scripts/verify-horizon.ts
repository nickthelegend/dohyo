/**
 * One-command proof check: every transaction Dohyo claims (contract uploads and
 * deploys from deployments/testnet.json, every transaction in
 * deployments/proof.json, the season payout proof and the storage payments) is looked up on Horizon testnet and must be
 * `successful: true`. Exits 1 if any is missing or failed. It also warns when the accounts behind the game can't pay
 * for a day of newcomers.
 *
 *   pnpm verify
 */
import { readFileSync, existsSync } from "node:fs";
import { Agon, VISITORS, fightsLeft, server, spendable, storagePrice, stroopsToXlm, type Payer } from "../packages/sdk/src/index.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const dep = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"));
const proofPath = new URL("../deployments/proof.json", import.meta.url);
const proof: { label: string; hash: string }[] = existsSync(proofPath) ? JSON.parse(readFileSync(proofPath, "utf8")).transactions : [];

const claims: { label: string; hash: string }[] = [];
type Deployed = { uploadTx: string; deployTx: string };
const contracts = Object.entries(dep.sets as Record<string, Record<string, Deployed | number>>).flatMap(([set, s]) => Object.entries(s).filter(([, c]) => typeof c === "object").map(([name, c]) => [`${name}, set ${set}`, c as Deployed] as const));
for (const [name, c] of [...contracts, ["squads", dep.squads as Deployed] as const, ...(dep.quick ? [["quick bout", dep.quick as Deployed] as const] : []), ...(dep.live ? [["live bout", dep.live as Deployed] as const] : [])]) {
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

/** The money behind the main button, of the server that is online: it says itself which accounts it pays with. A warning, not a failure: it can run low without any claim being wrong. */
const API = process.env.DOHYO_SERVER ?? "https://dohyo-api.201-18-198-162.sslip.io/api";
const ask = async (path: string) => {
  const res = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
const perKb = await storagePrice();
console.log(`\nStorage costs ${perKb.toFixed(2)} XLM per KB for 30 days`);
try {
  const [{ relay, keeper }, { bots }] = (await Promise.all([ask("/health"), ask("/house")])) as [{ relay: string; keeper: string }, { bots: { name: string; address: string }[] }];
  // Iwao pays for a newcomer's fight too: it takes the other corner.
  const who: { name: string; address: string; pays?: Payer }[] = [{ name: "Relay", address: relay, pays: "relay" }, { name: "Keeper", address: keeper, pays: "keeper" }, ...bots.map((b) => ({ ...b, pays: b.name === "Iwao" ? ("talos" as const) : undefined }))];
  for (const { name, address, pays } of who) {
    const have = await spendable(server, address);
    const left = pays ? fightsLeft({ [pays]: have } as Record<Payer, bigint>, perKb) : null;
    const room = pays === "relay" || pays === "keeper" ? null : await new Agon(address).rooms.balance(address);
    const low = [left !== null && left < VISITORS ? `pays for ${left} first fights, want ${VISITORS}` : "", room !== null && room < 100_000_000n ? "room wallet under 10 XLM" : "", left === null && have < 5_000_000_000n ? "under 500 XLM" : ""].filter(Boolean).join(", ");
    console.log(`${low ? "WARN" : "ok  "}  ${name.padEnd(9)} ${stroopsToXlm(have).padStart(10)} XLM${left === null ? "" : `, ${left} first fights`}${room === null ? "" : `, ${stroopsToXlm(room)} in its room wallet`}${low ? `: ${low}` : ""}`);
  }
} catch (e) {
  console.log(`WARN  the server didn't answer, so its accounts weren't looked at: ${(e as Error).message}`);
}
process.exit(bad ? 1 : 0);
