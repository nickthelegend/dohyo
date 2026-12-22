import { describe, expect, it } from "vitest";
import { roundAt, roundTime, roundMessage, drawRound, QUICKNET, DRAW_LEAD_ROUNDS } from "../../src/drand.js";
import { FIGHT_MARKETS, formatUsd, market, priceToNumber, scorePct } from "../../src/markets.js";
import { stroopsToXlm, xlmToStroops } from "../../src/network.js";
import { unmask } from "../../src/agon.js";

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

describe("prices on screen", () => {
  it("groups thousands and keeps the decimals steady for a price's size", () => {
    expect(formatUsd(45324)).toBe("45,324");
    expect(formatUsd(1465.6)).toBe("1,465.60");
    expect(formatUsd(214.3)).toBe("214.30");
    expect(formatUsd(57.27)).toBe("57.270");
    expect(formatUsd(1.09)).toBe("1.0900");
    expect(formatUsd(0.1111)).toBe("0.11110");
    expect(formatUsd(0.0099)).toBe("0.0099000");
    expect(formatUsd(11916500000000n)).toBe("0.11917");
  });
  it("adds digits where a verdict needs them", () => {
    expect(formatUsd(45324.5, 1)).toBe("45,324.50");
    expect(formatUsd(0.111079, 1)).toBe("0.111079");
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
    expect(stroopsToXlm(xlmToStroops("9995"))).toBe("9,995.00");
  });
});

describe("the coins on offer", () => {
  // All 20 were accepted by Clash, Royale and Rooms on Dec 22 2026. Before changing this list, run test/testnet/picker.test.ts.
  it("are the ones the contracts were asked about", () => {
    expect(FIGHT_MARKETS.map((m) => m.symbol).join(" ")).toBe("BTC ETH XLM SOL XRP ADA AVAX DOT LINK ATOM UNI XAU EUR GBP CHF CAD MXN BRL ARS THB");
  });
  it("leave out Polygon, which still has its name for old prices", () => {
    expect(FIGHT_MARKETS.some((m) => m.symbol === "MATIC")).toBe(false);
    expect(market("MATIC").name).toBe("Polygon");
  });
});

describe("one of Reflector's stored publishes", () => {
  const at = (hex: string) => Uint8Array.from(Buffer.from(hex.padEnd(64, "0"), "hex"));
  it("puts each price with its asset when some have none", () => {
    // Recorded from the crypto feed at 1797935400: assets 9 and 11 had no price.
    const got = unmask({ mask: at("fff5"), prices: Array.from({ length: 14 }, (_, i) => BigInt(i + 1)) });
    expect(got.map(([i]) => i)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13, 14, 15]);
    expect(got.find(([i]) => i === 13)).toEqual([13, 12n]);
  });
  it("reads the ninth asset from the second byte", () => {
    expect(unmask({ mask: at("ff01"), prices: Array.from({ length: 9 }, (_, i) => BigInt(i + 1)) }).at(-1)).toEqual([8, 9n]);
  });
});
