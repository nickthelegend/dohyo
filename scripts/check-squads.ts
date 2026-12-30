/** Public, read-only testnet check. Squads stores ledger close time, not ledger number. */
import { Agon, TESTNET, secondKeySeat, type SquadOnChain } from "../packages/sdk/src/index.ts";
import { squadBots } from "../apps/server/src/squad-bots.ts";

// Testnet ledger observed on Dec 31 2026 (IST), before changing the seating policy.
const baseline = 6528674;
async function check() {
  const args = process.argv.slice(2);
  const raw = args[0] === "--after" ? args[1] : args[0]?.replace(/^--after=/, "") ?? String(baseline);
  if (!/^[1-9]\d{0,9}$/.test(raw) || args.length > (args[0] === "--after" ? 2 : 1)) throw new Error("Usage: pnpm check:squads [--after LEDGER]");
  const res = await fetch(`${TESTNET.horizonUrl}/ledgers/${raw}`);
  if (!res.ok) throw new Error(`Testnet ledger ${raw} could not be read (HTTP ${res.status}).`);
  const { sequence, closed_at } = await res.json() as { sequence: number; closed_at: string };
  const cutoff = Date.parse(closed_at) / 1000;
  if (sequence !== Number(raw) || !Number.isSafeInteger(cutoff)) throw new Error("Testnet returned an invalid ledger.");

  const { squads, season } = new Agon();
  const all: SquadOnChain[] = [];
  let next = await squads.h.read<bigint>("count");
  while (next > 0n) {
    const page = await squads.list(next + 1n, 25);
    if (!page.length) throw new Error(`Squad #${next} is missing from the registry.`);
    for (const s of page) {
      if (s.id !== next) throw new Error(`Expected squad #${next} but received #${s.id}.`);
      all.push(s);
      next--;
    }
  }
  const bots = new Set(await squadBots(all.flatMap((s) => s.members), season));
  console.log(`Testnet Squads ${squads.h.id}`);
  console.log(`Checking squads created after ledger ${sequence} (${closed_at}).`);
  console.log("Squad | Created (UTC) | House seats | Name");
  let old = 0, violations = 0;
  for (const s of all.reverse()) {
    const seats = s.members.filter((m) => bots.has(m)).length;
    const second = secondKeySeat(s);
    const label = second && !bots.has(second) ? " | member's second key" : "";
    const violation = seats >= 2 && s.created_at > BigInt(cutoff);
    if (violation) violations++;
    else if (seats >= 2) old++;
    console.log(`#${s.id} | ${new Date(Number(s.created_at) * 1000).toISOString().slice(0, 19)} | ${seats} | ${JSON.stringify(s.name)}${label}${violation ? "  FAIL" : ""}`);
  }
  console.log(`${all.length} squads. Two or more house seats: ${old} at or before the cutoff, ${violations} after.`);
  if (violations) process.exitCode = 1;
}

check().catch((error) => {
  console.error("Could not check every squad.", error.message);
  process.exitCode = 2;
});
