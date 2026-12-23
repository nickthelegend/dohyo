/** What the pickers offer, on the recorded day (packages/sdk/test/unit/still.test.ts has the rule itself). */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { FIGHT_MARKETS, STILL_FOR, measure, type Day } from "@dohyo/sdk";
import { LENGTHS, notToday, offerOf } from "../src/lib/offer";

const file = JSON.parse(readFileSync(new URL("../../../packages/sdk/test/fixtures/reflector-day.json", import.meta.url), "utf8")) as { from: number; step: number; prices: Record<string, (string | null)[]> };
const days = new Map<string, Day>(Object.entries(file.prices).map(([s, l]) => [s, new Map(l.flatMap((p, i) => (p ? [[file.from + i * file.step, BigInt(p)] as const] : [])))]));
const NOW = 1_798_000_000;
const today = offerOf(measure(days, NOW), NOW);

it("up or down: the eleven coins at every length, gold and the currencies at none", () => {
  const offered = FIGHT_MARKETS.filter((m) => today.fit(m.symbol, null, 1) !== null).map((m) => m.symbol);
  expect(offered).toEqual(FIGHT_MARKETS.filter((m) => m.kind === "coin").map((m) => m.symbol));
  expect(notToday(today, "XAU")).toBe("Gold: hardly moves today");
});
it("against a coin, gold is offered", () => {
  expect(LENGTHS.map((r) => today.ok("XAU", "BTC", r))).toEqual([true, true, true, true, true]);
});
it("a length that fails moves to the shortest that passes", () => {
  expect(today.ok("EUR", "GBP", 1)).toBe(false);
  expect(today.fit("EUR", "GBP", 1)).toBe(2);
  expect(today.fit("EUR", "GBP", 12)).toBe(12);
  // Rooms run 5, 15 or 60 minutes.
  expect(today.fit("EUR", "GBP", 1, [1, 3, 12])).toBe(3);
});
it("while the server hasn't said, or not lately, only coins, and the reason is another one", () => {
  for (const o of [offerOf(undefined, NOW), offerOf(null, NOW), offerOf({ at: NOW - STILL_FOR - 1, not: [] }, NOW)]) {
    expect(FIGHT_MARKETS.filter((m) => o.fit(m.symbol, null, 1) !== null)).toHaveLength(11);
    expect(o.ok("XAU", "BTC", 1)).toBe(false);
    expect(notToday(o, "XAU")).toBe("Gold: not measured yet");
  }
});
