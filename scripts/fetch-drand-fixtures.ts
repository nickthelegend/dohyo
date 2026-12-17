/**
 * Saves REAL drand quicknet rounds as Royale test fixtures: the draw rounds
 * for start boundaries T0 + k*300 that contracts/royale/src/test.rs uses.
 * Each round is checked with the BLS pairing before it is written.
 *
 *   pnpm fixtures:drand
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bytesToHex, drawRound, fetchRound, uncompressG1 } from "../packages/sdk/src/drand.ts";

const T0 = 1_797_516_000;
const out = fileURLToPath(new URL("../contracts/fixtures/drand-quicknet.json", import.meta.url));
const rounds = [];
for (let k = 1; k <= 3; k++) {
  const start = T0 + k * 300;
  const r = await fetchRound(drawRound(start));
  rounds.push({ start_ts: start, round: r.round, randomness: r.randomness, signature_uncompressed: bytesToHex(uncompressG1(r.signature)) });
  console.log(`start ${start} -> round ${r.round} ok`);
}
writeFileSync(out, JSON.stringify({ source: "https://api.drand.sh (quicknet)", fetched_at: new Date().toISOString(), rounds }, null, 2) + "\n");
console.log(`wrote ${out}`);
