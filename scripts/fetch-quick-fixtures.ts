/**
 * Saves what the quick bout's contract tests run on, all of it real:
 * - the prices Reflector published on testnet for BTC, ETH, XLM and SOL over a whole drum (241 bells, 20 hours),
 *   read from its own update events, and
 * - drand's rounds for eight joins right after that day. Each one is checked with the BLS pairing before it is written.
 *
 * Testnet's RPC keeps events for a week, so a new run takes a newer day. `pnpm fixtures:quick`
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bytesToHex, fetchRound, roundAt, uncompressG1 } from "../packages/sdk/src/drand.ts";
import { reflectorWeek } from "./quick-week.ts";

const COINS = ["BTC", "ETH", "XLM", "SOL"];
const PIECES = 240;
const LEAD_ROUNDS = 4;
const week = await reflectorWeek();
const bells = [...week.keys()].slice(-PIECES - 13, -12); // an hour ago and earlier, so nothing is still on its way
const end = bells.at(-1)!;
const prices = Object.fromEntries(COINS.map((c) => [c, bells.map((t) => String(week.get(t)![c]))]));
const joins = [];
for (let k = 0; k < 8; k++) {
  const at = end + 300 + 7 + k * 41;
  const r = await fetchRound(roundAt(at) + LEAD_ROUNDS);
  joins.push({ joined_at: at, round: r.round, randomness: r.randomness, signature_uncompressed: bytesToHex(uncompressG1(r.signature)) });
}
const out = fileURLToPath(new URL("../contracts/fixtures/quick-day.json", import.meta.url));
const source = "Reflector's update events on testnet (crypto feed), and https://api.drand.sh (quicknet)";
writeFileSync(out, JSON.stringify({ source, fetched_at: new Date().toISOString(), day_start: bells[0], day_end: end, prices, joins }, null, 1) + "\n");
console.log(`${bells.length} bells, ${new Date(bells[0]! * 1000).toISOString()} to ${new Date(end * 1000).toISOString()}, ${joins.length} joins: ${out}`);
