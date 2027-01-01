/**
 * The bouts of the first quick contract (contracts/quick), for the page that still shows them: five real minutes of a past
 * day. The contract knows only the prices at both ends. The way between them comes from an exchange's one-minute candles,
 * for watching only, and is brought to the contract's two scores.
 */
import { RESOLUTION, statusOf, trailing, type Minute, type QuickBout } from "@dohyo/sdk";
import type { Pt, Race } from "./live";
import { settleLine } from "./settle";

/** SCORE_SCALE is 1e9 for 100%. */
const percent = (score: bigint) => Number(score) / 1e7;

/** One coin's way through the minutes that counted, forward when it goes the way that won. Empty where the exchange has no prices. */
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

/** Those minutes as a race, which ends at the contract's scores. Null without four prices. */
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

/** Which minutes were fought, as somebody in `zone` reads a clock: { day: "Thu, Dec 24", date: "Dec 24", from: "09:35", to: "09:40" }. */
export function foughtAt(b: Pick<QuickBout, "start_ts">, zone?: string) {
  const start = Number(b.start_ts) * 1000;
  const of = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: zone, ...o });
  const time = of({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const day = of({ weekday: "short", month: "short", day: "numeric" }).format(start);
  return { day, date: day.slice(day.indexOf(" ") + 1), from: time.format(start), to: time.format(start + RESOLUTION * 1000) };
}
