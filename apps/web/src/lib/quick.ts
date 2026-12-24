/**
 * The quick bout: two coins, five real minutes of the last day, drawn after both have picked (contracts/quick).
 *
 * The contract knows only the prices at both ends, because Reflector has one price every five minutes. The way between
 * them comes from the exchange's one-minute candles, for watching only, and is brought to the contract's two scores.
 */
import { RESOLUTION, fightPath, numberAt, statusOf, technique, trailing, type Clash, type Minute, type QuickBout, type TechniqueId } from "@dohyo/sdk";
import type { Pt, Race } from "./live";
import { settleLine } from "./settle";

export type QuickPhase = "open" | "drawing" | "finishing" | "won" | "back";
/** `drawing`: nobody can know the number yet. `finishing`: it is out, and the contract hasn't used it yet. */
export function quickPhase(b: QuickBout, now: number): QuickPhase {
  const st = statusOf(b.status);
  if (st === "Open") return "open";
  if (st === "Matched") return now < numberAt(b) ? "drawing" : "finishing";
  return st === "Won" ? "won" : "back";
}

/** SCORE_SCALE is 1e9 for 100%. */
const percent = (score: bigint) => Number(score) / 1e7;

/** One coin's way through the drawn minutes, forward when it goes the drawn way. Empty where the exchange has no prices. */
function lineOf(rows: readonly Minute[], start: number, rise: boolean): Pt[] {
  const base = trailing(rows, start);
  if (!base) return [];
  const out: Pt[] = [];
  for (let t = 0; t <= RESOLUTION; t += 5) {
    const v = trailing(rows, start + t);
    if (v) out.push({ t, v: (v / base - 1) * 100 * (rise ? 1 : -1) });
  }
  return out;
}

/** The drawn minutes as a race, which ends at the contract's scores. Null until they are drawn, and without four prices. */
export function quickRace(b: QuickBout, a: readonly Minute[], other: readonly Minute[]): Race | null {
  const st = statusOf(b.status);
  if (st !== "Won" && st !== "Even") return null;
  const start = Number(b.start_ts);
  const [aNow, bNow] = [percent(b.a_score), percent(b.b_score)];
  const [la, lb] = [lineOf(a, start, b.rise), lineOf(other, start, b.rise)];
  return {
    a: settleLine(la, RESOLUTION, aNow),
    b: settleLine(lb, RESOLUTION, bNow),
    aNow,
    bNow,
    final: true,
    span: RESOLUTION,
    line: la.length > 1 && lb.length > 1,
  };
}

/**
 * The bout as the fight of five minutes that it is, for the ring and the replay of the fight page. Both corners carry the
 * drawn direction, so "goes forward" means the same for both. It has no number of its own there: a bout is (opener, n).
 */
export function asFight(b: QuickBout): Clash {
  const st = statusOf(b.status);
  const side = (symbol = "") => ({ market: { feed: 0, symbol }, up: b.rise });
  const over = st === "Won" || st === "Even";
  return {
    id: 0n, creator: b.a, joiner: b.b, a: side(b.a_coin), b: side(b.b_coin), b_open: !b.b, stake: b.stake, start_ts: b.start_ts, rounds: 1, created_at: b.opened_at,
    status: { tag: over ? "Settled" : "Matched", values: undefined } as unknown as Clash["status"],
    a_start: b.a_start, a_end: b.a_end, b_start: b.b_start, b_end: b.b_end, a_score: b.a_score, b_score: b.b_score, winner: b.winner, stale: false, settled_at: b.over_at,
  };
}

/** How it was won, by the rules of every other fight. Null without the exchange's minutes. */
export function quickWay(b: QuickBout, a: readonly Minute[], other: readonly Minute[]): TechniqueId | null {
  if (statusOf(b.status) !== "Won") return null;
  const start = Number(b.start_ts);
  const path = fightPath({ rows: a, up: b.rise, score: percent(b.a_score) }, { rows: other, up: b.rise, score: percent(b.b_score) }, start, start + RESOLUTION);
  return path && technique(path, b.winner === b.a ? "a" : "b");
}

/** The 240 pieces of five minutes that were in the drum, oldest first: 20 hours up to the bell `day_end`. */
export const PIECES = 240;
export const drumOf = (b: Pick<QuickBout, "day_end">) => ({ from: Number(b.day_end) - PIECES * RESOLUTION, to: Number(b.day_end) });
/** Where the drawn five minutes lie in it, 0 for the oldest piece. */
export const pieceOf = (b: Pick<QuickBout, "day_end" | "start_ts">) => (Number(b.start_ts) - drumOf(b).from) / RESOLUTION;

/** Which minutes were fought, as somebody in `zone` reads a clock: { day: "Thu, Dec 24", from: "09:35", to: "09:40" }. */
export function foughtAt(b: Pick<QuickBout, "start_ts">, zone?: string) {
  const start = Number(b.start_ts);
  const say = (s: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: zone, ...o }).format(new Date(s * 1000));
  const time = (s: number) => say(s, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return { day: say(start, { weekday: "short", month: "short", day: "numeric" }), from: time(start), to: time(start + RESOLUTION) };
}
