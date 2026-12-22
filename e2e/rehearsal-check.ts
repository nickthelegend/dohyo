/**
 * Reads every transaction of a rehearsal back from testnet and says which contracts it could touch. A contract call names
 * all it reads and writes beforehand, so a live game contract in that list means the rehearsal reached the live game.
 *
 *   node --import tsx e2e/rehearsal-check.ts deployments/rehearsal-proof.json [server.log ...]
 */
import { readFileSync } from "node:fs";
import { Address, rpc, type xdr } from "@stellar/stellar-sdk";
import { server } from "../packages/sdk/src/chain.ts";

type File = { sets: Record<string, Record<string, { contract: string }>>; squads: { contract: string } };
const file = (name: string) => JSON.parse(readFileSync(new URL(`../deployments/${name}.json`, import.meta.url), "utf8")) as File;
const [live, rehearsal] = [file("testnet"), file("rehearsal")];
const names = new Map<string, string>();
const put = (sets: File["sets"], label: (set: string) => string) => {
  for (const [set, c] of Object.entries(sets)) for (const g of ["clash", "rooms", "royale", "season"]) names.set(c[g].contract, `${label(set)} ${g}`);
};
put(live.sets, () => "LIVE");
put(rehearsal.sets, (set) => set);
names.set(live.squads.contract, "Squads registry");

const hashes = new Set(process.argv.slice(2).flatMap((f) => readFileSync(f, "utf8").match(/\b[0-9a-f]{64}\b/g) ?? []));
const seen = new Map<string, number>();
const bad: string[] = [];
let [read, failed] = [0, 0];
const missing: string[] = [];
const all = [...hashes];
const one = async (hash: string) => {
  const t = await server.getTransaction(hash);
  if (t.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return void missing.push(hash);
  read++;
  if (t.status === rpc.Api.GetTransactionStatus.FAILED) failed++;
  const env = t.envelopeXdr;
  const tx = env.type === "envelopeTypeTxFeeBump" ? env.value.tx.innerTx.value.tx : (env.value as xdr.TransactionV1Envelope).tx;
  if (tx.ext.type !== "sorobanData") return;
  const { readOnly, readWrite } = tx.ext.value.resources.footprint;
  const touched = new Set([...readOnly, ...readWrite].flatMap((k) => (k.type === "contractData" ? [Address.fromScAddress(k.value.contract).toString()] : [])));
  for (const a of touched) {
    const n = names.get(a);
    if (!n) continue;
    seen.set(n, (seen.get(n) ?? 0) + 1);
    if (n.startsWith("LIVE")) bad.push(`${hash} ${n}`);
  }
};
for (let i = 0; i < all.length; i += 8) await Promise.all(all.slice(i, i + 8).map(one));

console.log(`${read} transactions read back from testnet, ${failed} of them refused by the ledger`);
if (missing.length) console.log(`${missing.length} hashes the RPC doesn't know (another kind of hash, or older than a week): ${missing.join(" ")}`);
for (const [n, c] of [...seen].sort()) console.log(`  ${n.padEnd(16)} in ${c}`);
if (bad.length) console.log(`Reached the live game:\n  ${bad.join("\n  ")}`);
else console.log("No live game contract in any of them.");
process.exitCode = bad.length || !read ? 1 : 0;
