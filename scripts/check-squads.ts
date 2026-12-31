/** Public, read-only testnet check. Squads stores ledger close time, not ledger number. */
import { Agon, TESTNET, secondKeySeat, xlmBalance, type SquadOnChain } from "../packages/sdk/src/index.ts";
import { scripted } from "../apps/server/src/scripted.ts";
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
  let old = 0, violations = 0, strangers = 0;
  // Two house seats can move a vault without its member, so show what those vaults hold and whose seat is left.
  const risky = all.filter((s) => s.members.filter((m) => bots.has(m)).length >= 2);
  const held = new Map<bigint, bigint>();
  for (let i = 0; i < risky.length; i += 10)
    await Promise.all(risky.slice(i, i + 10).map(async (s) => held.set(s.id, s.vault ? await xlmBalance(s.vault) : 0n)));
  for (const s of all.reverse()) {
    const seats = s.members.filter((m) => bots.has(m)).length;
    const second = secondKeySeat(s);
    let label = second && !bots.has(second) ? " | member's second key" : "";
    if (held.has(s.id)) {
      const others = s.members.filter((m) => !bots.has(m)).map((m) => scripted(m.address) ?? "outside account");
      if (others.includes("outside account")) strangers++;
      label += ` | vault ${Number(held.get(s.id)) / 1e7} test XLM | other seat: ${others.join(", ") || "none"}`;
    }
    const violation = seats >= 2 && s.created_at > BigInt(cutoff);
    if (violation) violations++;
    else if (seats >= 2) old++;
    console.log(`#${s.id} | ${new Date(Number(s.created_at) * 1000).toISOString().slice(0, 19)} | ${seats} | ${JSON.stringify(s.name)}${label}${violation ? "  FAIL" : ""}`);
  }
  console.log(`${all.length} squads. Two or more house seats: ${old} at or before the cutoff, ${violations} after.`);
  const sum = [...held.values()].reduce((a, b) => a + b, 0n);
  console.log(`Those vaults hold ${Number(sum) / 1e7} test XLM. In ${strangers} of them the other seat isn't in deployments/script-accounts.json, our own list of test and demo players.`);
  if (violations) process.exitCode = 1;
}

check().catch((error) => {
  console.error("Could not check every squad.", error.message);
  process.exitCode = 2;
});
