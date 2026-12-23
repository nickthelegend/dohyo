/** Shared reads for the screens: every list here comes from the Clash and Royale contracts. */
import { Agon, RESOLUTION, closesAt, statusOf, type Clash, type Royale } from "@dohyo/sdk";
import { usePoll } from "./hooks";
import { asClash, joined } from "./past";
import { api } from "./server";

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
/**
 * One account's fights, or everybody's but those of bots among themselves, newest first. The house bots can fight each
 * other around the clock, so the newest few hundred on the contracts may all be theirs: the older ones come from our
 * server, which keeps a copy of every fight. When it doesn't answer, it's the newest 400 of each contract.
 */
export async function pastFights(who?: string): Promise<Clash[]> {
  const [fresh, kept] = await Promise.all([agon.clash.list(0n, 25), api.fights(who).catch(() => null)]);
  return joined(fresh, kept ? kept.map(asClash) : await agon.clash.all(400), who);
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
 * (our own ladder rule), a Royale win +40. Net is XLM won minus XLM lost in those results.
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
