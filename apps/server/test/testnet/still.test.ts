/** The measurement against testnet: the last day of real prices, a real fight and a real room. */
import { expect, it } from "vitest";
import { FIGHT_MARKETS, tieShare } from "@dohyo/sdk";
import { Stillness, onChain } from "../../src/still.ts";

it("measures the last day from the ledger, and every coin moves", async () => {
  const chain = onChain();
  const days = await chain.days(Date.now());
  expect([...days.keys()]).toEqual(FIGHT_MARKETS.map((m) => m.symbol));
  for (const m of FIGHT_MARKETS) {
    const share = tieShare(days.get(m.symbol)!, null, 1);
    console.log(`${m.symbol}: ${days.get(m.symbol)!.size} prices, ${share === null ? "unknown" : `${Math.round(share * 100)}%`} of five-minute rounds tied`);
    if (m.kind === "coin") expect(share, m.symbol).toBeLessThan(0.2);
  }
  const still = new Stillness(chain);
  expect(await still.refresh()).toBe(true);
  expect(still.why("BTC", null, 1)).toBeNull();
}, 60_000);

it("reads which coin a fight and a room are about", async () => {
  const chain = onChain();
  expect(await chain.clash(4n)).toMatchObject({ a: expect.any(String), free: expect.any(Boolean), rounds: 1 });
  expect(await chain.clash(9_999_999n)).toBeNull();
  expect(await chain.room(1)).toMatchObject({ symbol: expect.any(String), rounds: expect.any(Number) });
  expect(await chain.room(99_999)).toBeNull();
}, 60_000);
