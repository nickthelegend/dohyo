/**
 * A new visitor's whole path at storage prices far above today's. What each step stores is measured from a real
 * transaction (fixtures/steps.json); only the price is made up. The table in TESTING.md is this test's result.
 */
import { describe, expect, it } from "vitest";
import { EACH, WALLET_LIMIT, plan } from "../../src/index.js";
import measured from "../fixtures/steps.json" with { type: "json" };

/** The network asks for this much of what it ends up charging: seen on every real transaction of Dec 22. */
const ASKED = 1.15;
const stroops = (xlm: number) => BigInt(Math.round(xlm * 1e7));

/** Walks every step with fresh friendbot accounts. `price` is XLM for a new 1 KB entry for 30 days. */
function walk(price: number) {
  const have: Record<string, bigint> = {};
  let allowance = WALLET_LIMIT;
  return measured.steps.map(({ step, payer, kbDays }) => {
    const cost = (kbDays / 30) * price;
    const [charged, asked] = [stroops(cost), stroops(cost * ASKED)];
    const wallet = payer === "throwaway" ? EACH : (have[payer] ?? EACH);
    if (payer === "relay" && asked > allowance) return { step, cost: Math.round(cost), topUps: -1 };
    const { topUps } = plan(asked, wallet, payer === "throwaway" ? 0 : undefined);
    have[payer] = wallet + BigInt(topUps) * EACH - charged;
    if (payer === "relay") allowance -= charged;
    return { step, cost: Math.round(cost), topUps };
  });
}

describe("a new visitor while testnet storage is dear", () => {
  for (const [price, expected] of Object.entries({ 500: 0, 1500: 1, 4000: 5 })) {
    it(`gets through every step at ${price} XLM per KB for 30 days, with ${expected} top-ups`, () => {
      const rows = walk(Number(price));
      console.info([`${price} XLM per KB`, ...rows.map((r) => `${r.step}: ${r.cost} XLM${r.topUps ? `, ${r.topUps} top-ups` : ""}`)].join("\n  "));
      expect(rows.filter((r) => r.topUps < 0)).toEqual([]);
      expect(rows.reduce((n, r) => n + r.topUps, 0)).toBe(expected);
    });
  }
  it("is told the price, and sent to a past fight, only when one step costs more than five wallets", () => {
    const clash = measured.steps.find((s) => s.step === "Open a clash")!;
    const at = (price: number) => plan(stroops((clash.kbDays / 30) * price * ASKED), EACH).topUps;
    expect(at(30_000)).toBe(4);
    expect(() => at(31_000)).toThrow(/too dear/);
  });
});
