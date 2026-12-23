import { describe, it, expect } from "vitest";
import { EACH, FIRST_FIGHT, MOST, STROOPS, VISITORS, WALLET_LIMIT, fightCost, fightsLeft, reserveOf, type Payer } from "@dohyo/sdk";
import { Reserve } from "../src/reserve.ts";

const who: Record<Payer, string> = { relay: "R", keeper: "K", talos: "T" };
const xlm = (n: number) => BigInt(n) * STROOPS;

/** Balances in memory and the same top-up arithmetic as the SDK: whole accounts of 9,999 XLM, at most four. */
function purse(have: Record<string, bigint>, price: number, faucet: () => boolean) {
  return {
    price: async () => price,
    have: async (a: string) => have[a],
    topUp: async (a: string, short: bigint) => {
      const n = (short + EACH - 1n) / EACH;
      expect(n).toBeLessThanOrEqual(BigInt(MOST));
      if (!faucet()) throw new Error("Testnet's faucet didn't answer (HTTP 503). Try again in a minute.");
      have[a] += n * EACH;
    },
  };
}

describe("the reserve for a day without Friendbot", () => {
  it("holds 100 first fights at today's price, and never asks for more than four top-ups", () => {
    for (const price of [100, 150]) for (const n of Object.keys(FIRST_FIGHT) as Payer[]) expect(fightsLeft({ ...{ relay: WALLET_LIMIT, keeper: WALLET_LIMIT, talos: WALLET_LIMIT }, [n]: reserveOf(n, price) }, price)).toBeGreaterThanOrEqual(VISITORS);
    expect(reserveOf("relay", 1_500)).toBe(WALLET_LIMIT);
  });

  it("counts by the poorest account", () => {
    const rich = xlm(40_000);
    expect(fightsLeft({ relay: rich, keeper: fightCost("keeper", 144) * 3n + 1n, talos: rich }, 144)).toBe(3);
    expect(fightsLeft({ relay: 0n, keeper: rich, talos: rich }, 144)).toBe(0);
  });

  it("fills every account that is short, and leaves the others alone", async () => {
    const have = { R: xlm(7_676), K: xlm(8_526), T: xlm(9_789) };
    const r = new Reserve(who, purse(have, 144, () => true));
    await r.check();
    expect(r.fights).toBeGreaterThanOrEqual(VISITORS);
    expect(have.T).toBe(xlm(9_789));
    expect(r.out).toBeUndefined();
  });

  it("says how many are left with the faucet down, and says stop only at none", async () => {
    const have = { R: xlm(7_676), K: xlm(8_526), T: xlm(9_789) };
    let up = false;
    const r = new Reserve(who, purse(have, 144, () => up));
    await r.check();
    expect(r.fights).toBeGreaterThan(10);
    expect(r.error).toMatch(/faucet/);
    expect(r.out).toBeUndefined();
    have.R = xlm(50);
    await r.check();
    expect(r.fights).toBe(0);
    expect(r.out).toMatch(/faucet is down/);
    up = true;
    await r.check();
    expect(r.out).toBeUndefined();
  });
});
