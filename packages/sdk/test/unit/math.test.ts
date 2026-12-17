import { describe, expect, it } from "vitest";
import { roundAt, roundTime, roundMessage, drawRound, QUICKNET, DRAW_LEAD_ROUNDS } from "../../src/drand.js";
import { priceToNumber, scorePct } from "../../src/markets.js";
import { stroopsToXlm, xlmToStroops } from "../../src/network.js";

describe("drand quicknet timing", () => {
  it("roundTime and roundAt invert each other", () => {
    for (const r of [1, 2, 34906014]) expect(roundAt(roundTime(r))).toBe(r);
    expect(roundAt(QUICKNET.genesisTime - 1)).toBe(0);
  });
  it("draws a round published after the start boundary", () => {
    const start = 1797521400;
    expect(roundTime(drawRound(start))).toBeGreaterThan(start);
    expect(drawRound(start)).toBe(roundAt(start) + DRAW_LEAD_ROUNDS);
  });
  it("signs sha256 of the big-endian round number", () => {
    expect(roundMessage(1)).toHaveLength(32);
    expect(Buffer.from(roundMessage(1)).toString("hex")).not.toBe(Buffer.from(roundMessage(2)).toString("hex"));
  });
});

describe("units", () => {
  it("Reflector prices carry 14 decimals", () => {
    expect(priceToNumber(11916500000000n)).toBeCloseTo(0.119165, 6);
  });
  it("scores are 1e9 = +100%", () => {
    expect(scorePct(-2_960_000n)).toBe("-0.296%");
    expect(scorePct(0)).toBe("+0.000%");
  });
  it("XLM round-trips through stroops", () => {
    expect(xlmToStroops("2")).toBe(20_000_000n);
    expect(stroopsToXlm(xlmToStroops("1.5"))).toBe("1.50");
  });
});
