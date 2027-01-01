/** Recompute a paid bout from its immutable settlement record, even after its prices are gone everywhere else. */
import { Agon, statusOf } from "./agon.js";
import { scoresOf, type LiveBout } from "./live.js";
import type { QuickBout } from "./quick.js";
import type { Clash } from "./types.js";

export type FinishedBout = Clash | LiveBout | QuickBout;

function record(b: Clash | QuickBout) {
  const quick = "a_coin" in b;
  const status = statusOf(b.status);
  const tie = status === (quick ? "Even" : "Refunded");
  const win = status === (quick ? "Won" : "Settled");
  return {
    id: quick ? `${b.a}:${b.n}` : String(b.id),
    start: b.start_ts, rounds: quick ? 1 : b.rounds,
    a: quick ? b.a : b.creator, b: quick ? b.b : b.joiner,
    left: quick ? b.a_coin : b.a.market.symbol, right: quick ? b.b_coin : b.b.market.symbol,
    upA: quick ? b.rise : b.a.up, upB: quick ? b.rise : b.b.up,
    tie, win, stale: !quick && b.stale, status,
    a0: b.a_start, a1: b.a_end, b0: b.b_start, b1: b.b_end,
    scoreA: b.a_score, scoreB: b.b_score, winner: b.winner ?? null,
  };
}

// Rust i128 division and JS bigint division both truncate toward zero.
export const bellScore = (start: bigint, end: bigint, up: boolean) => ((end - start) * (up ? 1_000_000_000n : -1_000_000_000n)) / start;

function decimal(n: bigint, places: number) {
  const digits = (n < 0n ? -n : n).toString().padStart(places + 1, "0");
  return (n < 0n ? "−" : "") + (digits.slice(0, -places) + "." + digits.slice(-places)).replace(/\.?0+$/, "");
}

export function checkBout(chain: FinishedBout, displayed: FinishedBout = chain): { ok: boolean | null; lines: string[] } {
  if ("seen" in chain) return checkLive(chain, displayed);
  if ("seen" in displayed) return { ok: false, lines: ["✗ Mismatch · that is another kind of bout"] };
  const r = record(chain);
  if ((!r.tie && !r.win) || r.stale || !r.b || [r.a0, r.a1, r.b0, r.b1].some((v) => v <= 0n))
    return { ok: null, lines: ["No result with four prices is available."] };
  const a = bellScore(r.a0, r.a1, r.upA);
  const b = bellScore(r.b0, r.b1, r.upB);
  const winner = a === b ? null : a > b ? r.a : r.b;
  const seen = record(displayed);
  const same = (Object.keys(r) as (keyof typeof r)[]).every((k) => seen[k] === r[k]);
  const ok = same && a === r.scoreA && b === r.scoreB && winner === r.winner && r.tie === (a === b);
  const move = (coin: string, up: boolean, start: bigint, end: bigint) =>
    `${coin} ${up ? "↑" : "↓"}  ${decimal(start, 14)} → ${decimal(end, 14)}`;
  const result = winner ? `${a > b ? "A" : "B"} wins · ${winner.slice(0, 5)}…${winner.slice(-5)}` : "Tie · stakes returned";
  return { ok, lines: [
    `A · ${move(r.left, r.upA, r.a0, r.a1)}`,
    `B · ${move(r.right!, r.upB, r.b0, r.b1)}`,
    `A ${decimal(a, 7)}%  ·  B ${decimal(b, 7)}%`,
    ok ? `✓ ${result}` : `✗ Mismatch · ${result}`,
  ] };
}

/** A Live bout: what each exchange showed at both ends, the middle one of them, and who that makes the winner. */
function checkLive(chain: LiveBout, displayed: FinishedBout) {
  const status = statusOf(chain.status);
  const score = scoresOf(chain.seen);
  if ((status !== "Won" && status !== "Even") || !chain.b || !score) return { ok: null, lines: ["No result with prices is available."] };
  const winner = score.a === score.b ? undefined : score.a > score.b ? chain.a : chain.b;
  const plain = (b: FinishedBout) => JSON.stringify({ ...b, status: statusOf(b.status), winner: b.winner ?? null }, (_k, v) => (typeof v === "bigint" ? String(v) : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v));
  const ok = plain(chain) === plain(displayed) && score.a === chain.a_score && score.b === chain.b_score && (chain.winner ?? undefined) === winner && (status === "Even") === !winner;
  const pct = (n: bigint) => `${decimal(n, 7)}%`;
  const result = winner ? `${score.a > score.b ? "A" : "B"} wins · ${winner.slice(0, 5)}…${winner.slice(-5)}` : "Tie · stakes returned";
  return { ok, lines: [
    ...chain.seen.map((s) => `${s.name} · ${chain.a_coin} ${pct(bellScore(s.a_start, s.a_end, true))} · ${chain.b_coin} ${pct(bellScore(s.b_start, s.b_end, true))}`),
    `A · ${chain.a_coin} ${pct(score.a)}  ·  B · ${chain.b_coin} ${pct(score.b)}`,
    ok ? `✓ ${result}` : `✗ Mismatch · ${result}`,
  ] };
}

/** A new RPC read, independent of any page, server copy or previously loaded result. */
export async function readBout(id: string): Promise<FinishedBout> {
  const chain = new Agon();
  if (/^[1-9]\d{0,18}$/.test(id)) return chain.clash.get(BigInt(id));
  const bout = /^(quick:)?([CG][A-Z2-7]{55})[:/]([1-9]\d{0,9})$/.exec(id);
  if (bout) return (bout[1] ? chain.quick : chain.live).get(bout[2], Number(bout[3]));
  throw new Error("Give a fight number, a Live bout as opener:number, or quick:opener:number for one of the first quick bouts.");
}
