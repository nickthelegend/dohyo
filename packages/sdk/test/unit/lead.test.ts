import { describe, expect, it } from "vitest";
import { JOIN_LEAD, closesAt, nextBoundary, openRound } from "../../src/index.js";

describe("nobody comes in later than four minutes before a bell", () => {
  const BELL = 1_797_901_200;
  it("closes a fight four minutes before its opening bell", () => {
    expect(JOIN_LEAD).toBe(240);
    expect(closesAt(BigInt(BELL))).toBe(BELL - 240);
  });
  it("goes to the next bell when less than that is left", () => {
    expect(nextBoundary(JOIN_LEAD, BELL - 240)).toBe(BELL);
    expect(nextBoundary(JOIN_LEAD, BELL - 239)).toBe(BELL + 300);
  });
  it("takes a room bet for the first round that is still open, whatever its length", () => {
    for (const period of [300, 900, 3_600]) {
      expect(openRound(period, BELL - 240)).toBe(BELL);
      expect(openRound(period, BELL - 239)).toBe(BELL + period);
      expect(openRound(period, BELL)).toBe(BELL + period);
    }
  });
});
