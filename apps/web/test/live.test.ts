/** The Live bout's page, in numbers: its lines are the contract's own sums on signed prices, and they end where it decides. */
import { describe, expect, it } from "vitest";
import { LIVE, raceAt, type LiveBout, type Tick } from "@dohyo/sdk";
import { leadOn, livePull, liveRace, percent, sceneOf, warmUpRace } from "../src/lib/livebout";

const START = 1_798_800_000;
/** One signed second: every exchange shows both coins, each a little beside the others. */
const tick = (at: number, xlm: number, dot: number): Tick => ({
  at,
  reports: [0, 1, 2].map((by) => ({ by, sig: "", prices: { XLM: BigInt(Math.round(xlm * (1 + by / 1e4) * 1e8)), DOT: BigInt(Math.round(dot * (1 + by / 1e4) * 1e8)) } })),
});
const minute = Array.from({ length: 61 }, (_, i) => tick(START + i, 100 * (1 + i / 6e4), 50 * (1 - i / 6e4)));
const bout = (x: Partial<LiveBout> = {}): LiveBout => ({
  a: "A", n: 1, a_coin: "XLM", b: "B", b_coin: "DOT", stake: 20_000_000n, status: { tag: "Matched" }, opened_at: 0n, joined_at: BigInt(START - 11), start_ts: BigInt(START), end_ts: BigInt(START + 60),
  seen: [], a_score: 0n, b_score: 0n, over_at: 0n, owed: [], ...x,
});

describe("the Live bout", () => {
  it("goes from the open corner over the bot's pick to the payment, by the clock of the contract", () => {
    const open = bout({ status: { tag: "Open" }, b: undefined, b_coin: undefined, start_ts: 0n, end_ts: 0n });
    expect([sceneOf(open, START - 30, false), sceneOf(open, START - 20, true)]).toEqual(["open", "picked"]);
    expect([-1, 0, 59.9, 60, 900].map((s) => sceneOf(bout(), START + s, true))).toEqual(["ready", "live", "live", "paying", "paying"]);
    expect([sceneOf(bout({ status: { tag: "Won" } }), START + 30, false), sceneOf(bout({ status: { tag: "Even" } }), 0, false)]).toEqual(["won", "even"]);
  });
  it("says that the money is back wherever nobody won or lost", () => {
    for (const tag of ["NoPrice", "TooLate", "TakenBack"] as const) expect(sceneOf(bout({ status: { tag } }), START + 30, false)).toBe("back");
  });
  it("draws every signed second since the start, and nothing where the first one is missing", () => {
    const r = liveRace(bout(), minute.slice(0, 31));
    expect([r.a.length, r.b.length, r.a[0], r.final, r.span]).toEqual([31, 31, { t: 0, v: 0 }, false, LIVE.length]);
    expect(r.aNow).toBeCloseTo(0.05, 6);
    expect(r.bNow).toBeCloseTo(-0.05, 6);
    expect(liveRace(bout(), minute.slice(3, 31)).aNow).toBeNull();
    expect(liveRace(bout(), []).a).toEqual([]);
  });
  it("shows the same score as the contract gets from the first and the last second", () => {
    const chain = raceAt(minute[0], minute[60], "XLM", "DOT")!;
    const r = liveRace(bout(), minute);
    expect([r.aNow, r.bNow]).toEqual([percent(chain.a), percent(chain.b)]);
    const won = liveRace(bout({ status: { tag: "Won" }, winner: "A", a_score: chain.a, b_score: chain.b }), minute);
    expect([won.a.at(-1), won.b.at(-1), won.final]).toEqual([{ t: 60, v: percent(chain.a) }, { t: 60, v: percent(chain.b) }, true]);
    expect(won.a.slice(1, -1)).toEqual(r.a.slice(1, -1));
  });
  it("leaves out nothing but the way once nobody has the seconds any more", () => {
    const r = liveRace(bout({ status: { tag: "Won" }, winner: "B", a_score: 1_000_000n, b_score: 3_000_000n }), []);
    expect([r.line, r.a, r.b.at(-1)]).toEqual([false, [{ t: 0, v: 0 }, { t: 60, v: 0.1 }], { t: 60, v: 0.3 }]);
  });
  it("goes over the seconds after the end, which decide nothing", () => {
    expect(liveRace(bout(), [...minute, tick(START + 61, 900, 1)]).a.at(-1)!.t).toBe(60);
  });
  it("shows the last minute of both while the two wait", () => {
    const r = warmUpRace("XLM", "DOT", minute);
    expect([r.a.length, r.final, r.a[0].v]).toEqual([61, false, 0]);
    expect(r.aNow).toBeCloseTo(0.1, 6);
    expect(warmUpRace("XLM", "BTC", minute).a).toEqual([]);
  });
  it("measures how far apart a minute usually ends by the minutes before, and never by a few seconds", () => {
    const lively = (by: number) => Array.from({ length: 241 }, (_, i) => tick(START - 240 + i, 100 * (1 + (Math.floor(i / 5) % 2 ? by : 0) / 100), 50));
    expect(livePull(lively(0.02), "XLM", "DOT")).toBeCloseTo(0.6745 * 0.02 * Math.sqrt(12), 3);
    expect(livePull(lively(0), "XLM", "DOT")).toBe(0.008);
    expect(livePull(lively(0.02).slice(0, 30), "XLM", "DOT")).toBeNull();
  });
  it("pushes towards whoever is ahead, and stays level without prices", () => {
    const at = (a: number | null, b: number | null) => leadOn({ a: [], b: [], aNow: a, bNow: b, final: false, span: 60, line: true }, 0.05);
    expect([at(0.1, 0) > 0.9, at(0, 0.1) < -0.9, at(0.02, 0.02), at(null, 0.2)]).toEqual([true, true, 0, 0]);
  });
});
