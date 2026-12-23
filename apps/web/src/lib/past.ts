/** Fights that our server copied from the contracts, and how they go together with what the contracts say right now. */
import { market, type Clash } from "@dohyo/sdk";
import { houseName } from "./demo";
import type { FightCopy } from "./server";

export const asClash = (c: FightCopy): Clash => {
  const side = (s: FightCopy["a"]) => ({ market: { feed: s.symbol ? market(s.symbol).feed : 0, symbol: s.symbol }, up: s.up });
  return {
    id: BigInt(c.id), creator: c.creator, joiner: c.joiner, invited: c.invited, a: side(c.a), b: side(c.b), b_open: c.bOpen, stake: BigInt(c.stake), start_ts: BigInt(c.startTs), rounds: c.rounds,
    created_at: 0n, status: { tag: c.status }, a_start: BigInt(c.a.start), a_end: BigInt(c.a.end), b_start: BigInt(c.b.start), b_end: BigInt(c.b.end),
    a_score: BigInt(c.a.score), b_score: BigInt(c.b.score), winner: c.winner, stale: c.stale, settled_at: BigInt(c.settledAt),
  };
};
/** What the contracts say just now goes before our server's copy, and what one account asks for is only its own. */
export function joined(fresh: Clash[], kept: Clash[], who?: string): Clash[] {
  const all = new Map([...kept, ...fresh].map((c) => [c.id, c]));
  const wanted = (c: Clash) => (who ? c.creator === who || c.joiner === who : !houseName(c.creator) || (!!c.joiner && !houseName(c.joiner)));
  return [...all.values()].filter(wanted).sort((p, q) => Number(q.id - p.id));
}
