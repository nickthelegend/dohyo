/**
 * The quick bout: two coins, five real minutes of the last day, drawn after both have picked (contracts/quick).
 *
 * The contract knows only the prices at both ends, because Reflector has one price every five minutes. The way between
 * them comes from the exchange's one-minute candles, for watching only, and is brought to the contract's two scores.
 */
import { RESOLUTION, trailing, type Minute } from "@dohyo/sdk";
import type { Pt, Race } from "./live";
import { settleLine } from "./settle";

export type QuickStatus = "Open" | "Matched" | "Won" | "Even" | "NoPrice" | "NoNumber" | "TooLate" | "TakenBack";
/** A bout as `get(opener, n)` tells it, with the contract's own names. */
export interface QuickBout {
  a: string;
  n: number;
  a_coin: string;
  b?: string;
  b_coin?: string;
  stake: bigint;
  status: QuickStatus;
  joined_at: number;
  draw_round: number;
  start_ts: number;
  rise: boolean;
  a_score: bigint;
  b_score: bigint;
  winner?: string;
}

/** drand quicknet, as in the contract: round 1 came at the genesis, and one every three seconds since. */
const GENESIS = 1_692_803_367;
const PERIOD = 3;
/** When drand publishes the number of this bout. */
export const numberAt = (b: Pick<QuickBout, "draw_round">) => GENESIS + (b.draw_round - 1) * PERIOD;

export type QuickPhase = "open" | "drawing" | "finishing" | "won" | "back";
/** `drawing`: nobody can know the number yet. `finishing`: it is out, and the contract hasn't used it yet. */
export function quickPhase(b: QuickBout, now: number): QuickPhase {
  if (b.status === "Open") return "open";
  if (b.status === "Matched") return now < numberAt(b) ? "drawing" : "finishing";
  return b.status === "Won" ? "won" : "back";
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
  if (b.status !== "Won" && b.status !== "Even") return null;
  const [aNow, bNow] = [percent(b.a_score), percent(b.b_score)];
  const [la, lb] = [lineOf(a, b.start_ts, b.rise), lineOf(other, b.start_ts, b.rise)];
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

/** Which minutes were fought, as somebody in `zone` reads a clock: { day: "Thu, Dec 24", from: "09:35", to: "09:40" }. */
export function foughtAt(b: Pick<QuickBout, "start_ts">, zone?: string) {
  const say = (s: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: zone, ...o }).format(new Date(s * 1000));
  const time = (s: number) => say(s, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return { day: say(b.start_ts, { weekday: "short", month: "short", day: "numeric" }), from: time(b.start_ts), to: time(b.start_ts + RESOLUTION) };
}
