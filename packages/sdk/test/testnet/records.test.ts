/** What the vaults hold and won, read from the ledger all at once, against the contracts' own answer for each. */
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { Agon } from "../../src/index.js";

it("the squads' records in one request are what the contracts answer one by one", async () => {
  const agon = new Agon();
  const vaults = (await agon.squads.list(0n, 25)).concat(await agon.squads.list(10n, 9)).filter((s) => s.vault);
  const found = await agon.squads.records(vaults.map((s) => s.vault!));
  expect(found.size).toBe(new Set(vaults.map((s) => s.vault)).size);
  expect([...found.values()].some((r) => r.stats.fights > 0 && r.balance > 0n)).toBe(true);
  for (const s of vaults.filter((_, i) => i % 4 === 0)) {
    const r = await agon.squads.record(s.id, s.vault);
    expect(found.get(s.vault!), s.name).toEqual({ balance: r.balance, stats: { ...r.stats } });
  }
  // An address nobody ever used.
  const nobody = StrKey.encodeContract(Keypair.random().rawPublicKey());
  expect((await agon.squads.records([nobody])).get(nobody)).toEqual({ balance: 0n, stats: { fights: 0, wins: 0, losses: 0, draws: 0, staked: 0n, returned: 0n } });
}, 60_000);
