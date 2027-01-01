/** The bouts of the first quick contract, as the page that still shows them draws them: they end where the contract says. */
import { describe, expect, it } from "vitest";
import type { Minute, QuickBout } from "@dohyo/sdk";
import { foughtAt, quickRace } from "../src/lib/quick";

const START = 1_798_104_900;
const minutes = (price: (i: number) => number): Minute[] =>
  Array.from({ length: 16 }, (_, i) => ({ t: START - 600 + i * 60, o: price(i), h: price(i), l: price(i), c: price(i) }));
const up = minutes((i) => 100 + i * 0.1);
const down = minutes((i) => 50 - i * 0.02);
const bout = (x: Partial<QuickBout> = {}): QuickBout => ({
  a: "A", n: 1, a_coin: "BTC", b: "B", b_coin: "ETH", stake: 10_000_000n, status: { tag: "Won" }, opened_at: 0n, joined_at: BigInt(START + 40_000), day_end: 0n, draw_round: 1n,
  number: new Uint8Array(32), start_ts: BigInt(START), rise: true, a_start: 0n, a_end: 0n, b_start: 0n, b_end: 0n, a_score: 4_900_000n, b_score: -2_000_000n, winner: "A", over_at: 0n, owed: [], ...x,
});

describe("a past quick bout", () => {
  it("ends on the contract's scores to the digit, whatever the exchange says", () => {
    const r = quickRace(bout(), up, down)!;
    expect([r.a.at(-1), r.b.at(-1)]).toEqual([{ t: 300, v: 0.49 }, { t: 300, v: -0.2 }]);
    expect([r.a[0].v, r.b[0].v]).toEqual([0, 0]);
    expect(r.line).toBe(true);
  });
  it("in a bout of falls the coin that falls goes forward", () => {
    const rises = quickRace(bout(), up, down)!;
    const falls = quickRace(bout({ rise: false, a_score: -4_900_000n, b_score: 2_000_000n, winner: "B" }), up, down)!;
    const half = (pts: { t: number; v: number }[]) => pts.find((p) => p.t === 150)!.v;
    expect(half(rises.a)).toBeGreaterThan(half(rises.b));
    expect(half(falls.a)).toBeLessThan(half(falls.b));
    expect(half(falls.a)).toBeCloseTo(-half(rises.a), 6);
  });
  it("says so when the exchange has no prices for those minutes, and still ends right", () => {
    const r = quickRace(bout(), [], down)!;
    expect(r.line).toBe(false);
    expect(r.a).toEqual([{ t: 0, v: 0 }, { t: 300, v: 0.49 }]);
  });
  it("shows no race where none was fought", () => {
    for (const status of ["Open", "Matched", "NoPrice", "NoNumber", "TooLate", "TakenBack"] as const) expect(quickRace(bout({ status }), up, down), status).toBeNull();
  });
  it("names the day and the minutes on the reader's clock", () => {
    expect(foughtAt({ start_ts: BigInt(START) }, "UTC")).toEqual({ day: "Thu, Dec 24", date: "Dec 24", from: "09:35", to: "09:40" });
    expect(foughtAt({ start_ts: BigInt(START) }, "Asia/Kolkata")).toMatchObject({ from: "15:05", to: "15:10" });
  });
});
