/** Shared reads for the Clashy-style screens: every list here comes from the Clash and Royale contracts. */
import { Agon, RESOLUTION, closesAt, priceToNumber, statusOf, type Clash, type Market, type Royale } from "@agon/sdk";
import { usePoll } from "./hooks";

export const agon = new Agon();

export type Phase = "open" | "waiting" | "live" | "settling" | "won" | "draw" | "void" | "expired" | "cancelled";
/** Where a clash is right now, from its on-chain status and the clock. */
export function phaseOf(c: Clash, now: number): Phase {
  const st = statusOf(c.status);
  const start = Number(c.start_ts);
  const end = start + c.rounds * RESOLUTION;
  // Nobody can come in any more four minutes before the bell. The stake goes back at the bell, or when its owner asks.
  if (st === "Open") return now < closesAt(start) ? "open" : "expired";
  if (st === "Matched") return now < start ? "waiting" : now < end ? "live" : "settling";
  if (st === "Settled") return c.winner ? "won" : "draw";
  if (st === "Refunded") return c.stale ? "void" : "draw";
  return "cancelled";
}
export const clashEnd = (c: Clash) => Number(c.start_ts) + c.rounds * RESOLUTION;

/** The newest clashes (the contract returns at most 25 per page), polled. */
export function useClashes(dep: unknown = 0, every = 15_000) {
  return usePoll(() => agon.clash.list(0n, 25), [dep], every);
}
/** Every clash, newest first, paging the contract's list (capped at 400). */
export async function allClashes(): Promise<Clash[]> {
  const out: Clash[] = [];
  let before = 0n;
  while (out.length < 400) {
    const page = await agon.clash.list(before, 25);
    if (!page.length) break;
    out.push(...page);
    before = BigInt(page[page.length - 1].id);
    if (before <= 1n) break;
  }
  return out;
}
export function useRoyales(dep: unknown = 0, every = 20_000) {
  return usePoll(() => agon.royale.list(0n, 20), [dep], every);
}

export interface Ranked {
  player: string;
  wins: number;
  losses: number;
  draws: number;
  royales: number;
  net: bigint;
  points: number;
}
/**
 * The all-time board, computed from settled on-chain results only: a Clash win is +25 points, a loss −15
 * (Clashy's ladder rule), a Royale win +40. Net is XLM won minus XLM lost in those results.
 */
export function rankPlayers(clashes: Clash[], royales: Royale[]): Ranked[] {
  const m = new Map<string, Ranked>();
  const get = (p: string) => {
    let r = m.get(p);
    if (!r) m.set(p, (r = { player: p, wins: 0, losses: 0, draws: 0, royales: 0, net: 0n, points: 0 }));
    return r;
  };
  for (const c of clashes) {
    const st = statusOf(c.status);
    if (!c.joiner) continue;
    if (st === "Settled" && c.winner) {
      const loser = c.winner === c.creator ? c.joiner : c.creator;
      const w = get(c.winner);
      const l = get(loser);
      w.wins++;
      w.points += 25;
      w.net += c.stake;
      l.losses++;
      l.points -= 15;
      l.net -= c.stake;
    } else if (st === "Settled" || st === "Refunded") {
      get(c.creator).draws++;
      get(c.joiner).draws++;
    }
  }
  for (const r of royales) {
    if (statusOf(r.status) === "Finished" && r.winner) {
      const w = get(r.winner);
      w.royales++;
      w.points += 40;
      w.net += r.stake * BigInt(r.entries.length - 1);
      for (const e of r.entries) if (e.player !== r.winner) get(e.player).net -= r.stake;
    }
  }
  return [...m.values()].sort((a, b) => b.points - a.points || Number(b.net - a.net) || b.wins - a.wins);
}

/**
 * Reflector's last hour on a market, oldest record first, with its newest price and the move across it. Rooms settle on
 * these records, so a room shows them and nothing else: the list, the headline and the chart's end always agree.
 */
export async function lastHour(m: Market) {
  const all = (await agon.oracle.history(m, 14)).slice().reverse();
  const end = Number(all[all.length - 1]?.timestamp ?? 0);
  const pts = all.filter((p) => Number(p.timestamp) >= end - 3600);
  const vals = pts.map((p) => priceToNumber(p.price));
  if (!vals.length) return null;
  const mins = Math.round((end - Number(pts[0].timestamp)) / 60);
  return {
    pts,
    vals,
    price: vals[vals.length - 1],
    move: vals.length > 1 ? (vals[vals.length - 1] / vals[0] - 1) * 100 : null,
    /** "1h", or how much of it Reflector has. */
    over: mins === 60 ? "1h" : `${mins}m`,
  };
}
