/**
 * The Live bout, worked out for the page: two coins race for 60 seconds on signed exchange prices (contracts/live). The
 * sums are the SDK's, which are the contract's, so the lines end exactly where the contract decides.
 */
import { LIVE, leadOf, raceAt, statusOf, type LiveBout, type Tick } from "@dohyo/sdk";
import type { Pt, Race } from "./live";
import { settleLine } from "./settle";

/**
 * What the ring shows. `picked`: a bot has said its coin, and its stake is on the way. `ready`: both picks are on Stellar
 * and the race is about to start. `paying`: the 60 seconds are over and the contract hasn't said so yet.
 */
export type Scene = "open" | "picked" | "ready" | "live" | "paying" | "won" | "even" | "back";
export function sceneOf(b: LiveBout, now: number, picked: boolean): Scene {
  const st = statusOf(b.status);
  if (st === "Open") return picked ? "picked" : "open";
  if (st === "Won") return "won";
  if (st === "Even") return "even";
  if (st !== "Matched") return "back";
  return now < Number(b.start_ts) ? "ready" : now < Number(b.end_ts) ? "live" : "paying";
}

/** SCORE_SCALE is 1e9 for 100%. */
export const percent = (score: bigint) => Number(score) / 1e7;

/** Both coins from the first of these seconds on, each against itself. Empty without prices of the first one. */
function lines(ticks: readonly Tick[], a: string, b: string): { a: Pt[]; b: Pt[] } {
  const first = ticks[0];
  const out = { a: [] as Pt[], b: [] as Pt[] };
  for (const t of ticks) {
    const s = raceAt(first, t, a, b);
    if (!s) continue;
    out.a.push({ t: t.at - first.at, v: percent(s.a) });
    out.b.push({ t: t.at - first.at, v: percent(s.b) });
  }
  return out;
}

/** The race so far. Once the contract has decided, it ends at the contract's scores, also where nobody has the seconds between any more. */
export function liveRace(b: LiveBout, ticks: readonly Tick[]): Race {
  const [start, end, st] = [Number(b.start_ts), Number(b.end_ts), statusOf(b.status)];
  const of = b.b_coin && ticks[0]?.at === start ? lines(ticks.filter((t) => t.at <= end), b.a_coin, b.b_coin) : { a: [], b: [] };
  const line = of.a.length > 1;
  if (st !== "Won" && st !== "Even") return { ...of, aNow: of.a.at(-1)?.v ?? null, bNow: of.b.at(-1)?.v ?? null, final: false, span: LIVE.length, line: true };
  const [aNow, bNow] = [percent(b.a_score), percent(b.b_score)];
  return { a: settleLine(of.a, LIVE.length, aNow), b: settleLine(of.b, LIVE.length, bNow), aNow, bNow, final: true, span: LIVE.length, line };
}

/** What both coins did in the minute up to now, while the two wait for the start. It decides nothing. */
export function warmUpRace(a: string, b: string, ticks: readonly Tick[]): Race {
  const of = lines(ticks, a, b);
  return { ...of, aNow: of.a.at(-1)?.v ?? null, bNow: of.b.at(-1)?.v ?? null, final: false, span: LIVE.length, line: true };
}

/**
 * The gap in % that is three quarters of the way to the rope: what a minute as lively as the minutes before the start would
 * end with, half of the time. Null without them.
 */
export function livePull(ticks: readonly Tick[], a: string, b: string): number | null {
  const step = 5;
  const by = new Map(ticks.map((t) => [t.at, t]));
  const gaps: number[] = [];
  for (const t of ticks) {
    const then = by.get(t.at - step);
    const s = then && raceAt(then, t, a, b);
    if (s) gaps.push(percent(s.a) - percent(s.b));
  }
  if (gaps.length < 40) return null;
  return Math.max(0.008, 0.6745 * Math.sqrt((gaps.reduce((n, g) => n + g * g, 0) / gaps.length) * (LIVE.length / step)));
}
/** From -1 (b far ahead) to 1. Level while a score is missing. Without a measured pull an ordinary minute's. */
export const leadOn = (race: Race, pull: number | null) => (race.aNow === null || race.bNow === null ? 0 : leadOf(race.aNow, race.bNow, pull ?? 0.04));
