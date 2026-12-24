/** The quick bout's arithmetic: when the number comes, which way the lines point, and that they end where the contract says. */
import { describe, expect, it } from "vitest";
import { numberAt, type Minute, type QuickBout } from "@dohyo/sdk";
import { PIECES, asFight, drumOf, foughtAt, pieceOf, quickPhase, quickRace, quickWay } from "../src/lib/quick";
import { canWatchAgain, raceAt } from "../src/lib/replay";

const START = 1_798_104_900;
const minutes = (price: (i: number) => number): Minute[] =>
  Array.from({ length: 16 }, (_, i) => ({ t: START - 600 + i * 60, o: price(i), h: price(i), l: price(i), c: price(i) }));
const up = minutes((i) => 100 + i * 0.1);
const down = minutes((i) => 50 - i * 0.02);
const bout = (x: Partial<QuickBout> = {}): QuickBout => ({
  a: "A", n: 1, a_coin: "BTC", b: "B", b_coin: "ETH", stake: 10_000_000n, status: { tag: "Won" }, opened_at: 0n, joined_at: BigInt(START + 40_000), day_end: 0n, draw_round: 1n,
  number: new Uint8Array(32), start_ts: BigInt(START), rise: true, a_start: 0n, a_end: 0n, b_start: 0n, b_end: 0n, a_score: 4_900_000n, b_score: -2_000_000n, winner: "A", over_at: 0n, owed: [], ...x,
});

describe("the quick bout", () => {
  it("knows drand's clock as the contract does: 10 to 12 seconds after the join", () => {
    for (let s = 0; s < 6; s++) {
      const joined = START + s;
      // contracts/quick: the round current at the join, and four more.
      const draw_round = Math.floor((joined - 1_692_803_367) / 3) + 1 + 4;
      const wait = numberAt({ draw_round: BigInt(draw_round) }) - joined;
      expect(wait).toBeGreaterThanOrEqual(10);
      expect(wait).toBeLessThanOrEqual(12);
      const b = bout({ status: "Matched", joined_at: BigInt(joined), draw_round: BigInt(draw_round) });
      expect([quickPhase(b, joined + wait - 1), quickPhase(b, joined + wait)]).toEqual(["drawing", "finishing"]);
    }
  });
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
  it("can be watched by the same clock as every other fight", () => {
    const r = quickRace(bout(), up, down)!;
    expect(canWatchAgain(r)).toBe(true);
    expect(raceAt(r, -1).a).toEqual([]);
    expect(raceAt(r, 150).a.at(-1)!.t).toBe(150);
    expect(raceAt(r, 300).aNow).toBe(0.49);
  });
  it("says so when the exchange has no prices for those minutes, and still ends right", () => {
    const r = quickRace(bout(), [], down)!;
    expect(r.line).toBe(false);
    expect(r.a).toEqual([{ t: 0, v: 0 }, { t: 300, v: 0.49 }]);
  });
  it("shows no race where none was fought", () => {
    for (const status of ["Open", "Matched", "NoPrice", "NoNumber", "TooLate", "TakenBack"] as const) expect(quickRace(bout({ status }), up, down), status).toBeNull();
    expect(quickPhase(bout({ status: "NoPrice" }), START)).toBe("back");
  });
  it("goes into the ring as a fight of those five minutes, both corners in the drawn direction", () => {
    const f = asFight(bout({ rise: false, winner: "B" }));
    expect([f.a.up, f.b.up, f.rounds, f.start_ts, f.winner, f.b_open]).toEqual([false, false, 1, BigInt(START), "B", false]);
    expect(asFight(bout({ b: undefined, b_coin: undefined, status: { tag: "Open" } })).b_open).toBe(true);
  });
  it("is won in a way that has a name, by whoever the contract says", () => {
    expect(quickWay(bout(), up, down)).toMatch(/^[a-z]+$/);
    expect(quickWay(bout(), [], down)).toBeNull();
    expect(quickWay(bout({ status: { tag: "Even" } }), up, down)).toBeNull();
  });
  it("finds the drawn piece in the drum, from the oldest to the newest", () => {
    const day_end = BigInt(START + 300);
    expect(pieceOf({ day_end, start_ts: BigInt(START) })).toBe(PIECES - 1);
    expect(pieceOf({ day_end, start_ts: day_end - 72_000n })).toBe(0);
    expect(drumOf({ day_end })).toEqual({ from: START + 300 - 72_000, to: START + 300 });
  });
  it("names the day and the minutes on the reader's clock", () => {
    expect(foughtAt({ start_ts: BigInt(START) }, "UTC")).toEqual({ day: "Thu, Dec 24", from: "09:35", to: "09:40" });
    expect(foughtAt({ start_ts: BigInt(START) }, "Asia/Kolkata")).toMatchObject({ from: "15:05", to: "15:10" });
  });
});
