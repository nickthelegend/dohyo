import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIGHT_MARKETS } from "../../src/markets.ts";
import { MOST_TIES, STILL_FOR, lengthFor, measure, moves, tieShare, type Day } from "../../src/still.ts";

/** Every price Reflector published for the app's coins from Dec 21 21:10 to Dec 22 21:10 UTC, read from the testnet ledger. */
const file = JSON.parse(readFileSync(new URL("../fixtures/reflector-day.json", import.meta.url), "utf8")) as { from: number; step: number; prices: Record<string, (string | null)[]> };
const real = new Map<string, Day>(Object.entries(file.prices).map(([s, l]) => [s, new Map(l.flatMap((p, i) => (p ? [[file.from + i * file.step, BigInt(p)] as const] : [])))]));
const day = (...prices: (number | null)[]): Day => new Map(prices.flatMap((p, i) => (p === null ? [] : [[i * 300, BigInt(p)] as const])));
const coins = FIGHT_MARKETS.filter((m) => m.kind === "coin").map((m) => m.symbol);
const NOW = 1_000_000;
const today = measure(real, NOW);
const LENGTHS = [1, 2, 3, 6, 12];

describe("the share of ties", () => {
  it("counts rounds that end where they began, at every five minutes", () => {
    expect(tieShare(day(100, 100, 101, 101, 101), null, 1)).toBe(3 / 4);
    expect(tieShare(day(100, 101, 100, 101, 100), null, 2)).toBe(1);
  });
  it("two coins tie when they moved equally far, whichever way each was called", () => {
    expect(tieShare(day(100, 110, 110), day(200, 180, 180), 1)).toBe(1);
    expect(tieShare(day(100, 110, 110), day(200, 210, 210), 1)).toBe(1 / 2);
  });
  it("cuts a move off after nine digits, as the contract does", () => {
    expect(tieShare(day(3_000_000_000, 3_000_000_002), null, 1)).toBe(1);
    expect(tieShare(day(3_000_000_000, 3_000_000_003), null, 1)).toBe(0);
  });
  it("says nothing when more than half of the rounds are unknown", () => {
    expect(tieShare(day(100, 101, null, null, null, 105), null, 1)).toBeNull();
  });
});

describe("a real day", () => {
  it("has 289 prices for each of the 20", () => {
    expect(real.size).toBe(20);
    for (const d of real.values()) expect(d.size).toBe(289);
  });
  it("gold tied in 99 of 100 rounds of five minutes, and in 91 of an hour", () => {
    expect(Math.round(tieShare(real.get("XAU")!, null, 1)! * 100)).toBe(99);
    expect(Math.round(tieShare(real.get("XAU")!, null, 12)! * 100)).toBe(91);
  });
  it("every coin is offered at every length, alone and against each other", () => {
    for (const a of coins) for (const b of [null, ...coins]) for (const r of LENGTHS) expect(moves(today, a, b, r, NOW), `${a} ${b} ${r}`).toBe(true);
  });
  it("gold and the currencies aren't offered up or down, at any length", () => {
    for (const m of FIGHT_MARKETS.filter((x) => x.kind !== "coin")) {
      expect(lengthFor(today, m.symbol, null, 1, LENGTHS, NOW), m.symbol).toBeNull();
      expect(moves(today, m.symbol, null, 12, NOW)).toBe(false);
    }
  });
  it("against a coin they are", () => {
    for (const m of FIGHT_MARKETS.filter((x) => x.kind !== "coin")) for (const c of coins) expect(moves(today, m.symbol, c, 1, NOW), `${m.symbol} ${c}`).toBe(true);
    expect(moves(today, "XAU", "CAD", 12, NOW)).toBe(false);
  });
  it("moves on to the shortest length that passes: euro against pound tied in 22% of five minutes and in under 20% of ten", () => {
    expect(tieShare(real.get("EUR")!, real.get("GBP")!, 1)).toBeGreaterThanOrEqual(MOST_TIES);
    expect(tieShare(real.get("EUR")!, real.get("GBP")!, 2)).toBeLessThan(MOST_TIES);
    expect(lengthFor(today, "EUR", "GBP", 1, LENGTHS, NOW)).toBe(2);
    expect(lengthFor(today, "GBP", "EUR", 6, LENGTHS, NOW)).toBe(6);
  });
});

it("what the app doesn't offer at all isn't offered here either", () => {
  for (const s of ["USDT", "EURC", "MATIC", "NOPE"]) for (const m of [today, null]) expect(moves(m, s, null, 1, NOW), s).toBe(false);
  expect(moves(today, "BTC", "USDC", 1, NOW)).toBe(false);
});

describe("without a measurement", () => {
  it("only coins are offered: none yet, one too old, or a length nobody measured", () => {
    for (const [s, r, now] of [[null, 1, NOW], [today, 1, NOW + STILL_FOR + 1], [today, 13, NOW]] as const) {
      expect(moves(s, "XLM", null, r, now)).toBe(true);
      expect(moves(s, "XLM", "BTC", r, now)).toBe(true);
      expect(moves(s, "EUR", "BTC", r, now)).toBe(false);
      expect(moves(s, "XAU", null, r, now)).toBe(false);
    }
  });
  it("too few prices count as still for gold, never for a coin", () => {
    const gap = measure(new Map([["XAU", day(100, null, null, null, 105)], ["BTC", day(100, null, null, null, 105)]]), NOW);
    expect(moves(gap, "XAU", null, 1, NOW)).toBe(false);
    expect(moves(gap, "BTC", null, 1, NOW)).toBe(true);
    expect(moves(gap, "XAU", "BTC", 1, NOW)).toBe(false);
  });
});
