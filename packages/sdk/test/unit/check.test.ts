import { expect, test } from "vitest";
import { bellScore, checkBout, type Clash, type LiveBout, type QuickBout } from "../../src/index.js";

const clash: Clash = {
  id: 1n, creator: "A", joiner: "B", stake: 1n, start_ts: 300n, rounds: 1, created_at: 0n, settled_at: 610n,
  a: { market: { feed: 0, symbol: "XLM" }, up: true }, b: { market: { feed: 0, symbol: "XLM" }, up: false },
  b_open: false, status: { tag: "Settled" }, stale: false, winner: "A",
  a_start: 11884810525636n, a_end: 11937121858449n, a_score: 4401528n,
  b_start: 11884810525636n, b_end: 11937121858449n, b_score: -4401528n,
};

test("both directions truncate toward zero and the check shows four lines", () => {
  expect(bellScore(3n, 2n, true)).toBe(-333333333n);
  expect(bellScore(3n, 2n, false)).toBe(333333333n);
  expect(checkBout(clash).lines).toHaveLength(4);
  expect(checkBout(clash).lines[3]).toContain("✓ A wins");
});
test("a changed price gives a cross even when the score still rounds the same way", () => {
  for (const key of ["a_start", "a_end", "b_start", "b_end"] as const) {
    const changed = { ...clash, [key]: clash[key] + 1n };
    expect(checkBout(clash, changed).lines[3]).toContain("✗");
  }
  expect(checkBout({ ...clash, a_end: clash.a_start }).ok).toBe(false);
  expect(checkBout({ ...clash, winner: "B" }).ok).toBe(false);
});
test("a tied refund checks, but a missing price or unpaid fight has no verdict", () => {
  const tied = { ...clash, status: { tag: "Refunded" as const }, winner: null, b: clash.a, b_score: clash.a_score };
  expect(checkBout(tied).ok).toBe(true);
  expect(checkBout({ ...tied, stale: true, a_end: 0n }).ok).toBeNull();
  expect(checkBout({ ...clash, status: { tag: "Matched" } }).ok).toBeNull();
});
test("Quick reverses both scores when falls win", () => {
  const quick: QuickBout = {
    a: "A", b: "B", a_coin: "XLM", b_coin: "ETH", n: 1, rise: false, status: "Won", winner: "B",
    a_start: 100n, a_end: 99n, b_start: 100n, b_end: 97n, a_score: 10000000n, b_score: 30000000n,
    start_ts: 300n, joined_at: 0n, opened_at: 0n, over_at: 0n, day_end: 0n, stake: 1n, number: new Uint8Array(), draw_round: 0n, owed: [],
  };
  expect(checkBout(quick).lines[3]).toContain("✓ B wins");
  expect(checkBout({ ...quick, rise: true }).ok).toBe(false);
});
test("a Live bout is worked out again exchange by exchange, and any other number gives a cross", () => {
  const live: LiveBout = {
    a: "A", b: "B", n: 1, a_coin: "XLM", b_coin: "DOT", stake: 1n, status: { tag: "Won" }, winner: "B", opened_at: 0n, joined_at: 1n, start_ts: 12n, end_ts: 72n, over_at: 75n, owed: [],
    seen: [{ name: "KRAKEN", a_start: 1000n, a_end: 1010n, b_start: 200n, b_end: 204n }, { name: "OKX", a_start: 1001n, a_end: 1001n, b_start: 201n, b_end: 207n }, { name: "GATE", a_start: 999n, a_end: 1003n, b_start: 200n, b_end: 201n }],
    a_score: 4_004_004n, b_score: 20_000_000n,
  };
  const { ok, lines } = checkBout(live, { ...live, status: "Won" });
  expect([ok, lines.length]).toEqual([true, 5]);
  expect(lines[0]).toBe("KRAKEN · XLM 1% · DOT 2%");
  expect(lines[4]).toContain("✓ B wins");
  expect(checkBout(live, { ...live, a_score: 1n }).ok).toBe(false);
  expect(checkBout({ ...live, winner: "A" }).ok).toBe(false);
  expect(checkBout({ ...live, seen: live.seen.slice(0, 1) }).ok).toBeNull();
  expect(checkBout({ ...live, status: "TooLate" }).ok).toBeNull();
});
