/** Opening a clash, the same way from Home, the lobby and a rematch. */
import { useNavigate } from "react-router-dom";
import { JOIN_LEAD, RESOLUTION, market, nextBoundary, resultOf, xlmToStroops, type Clash, type Side } from "@dohyo/sdk";
import { agon } from "./arena";
import { api } from "./server";
import { useWallet } from "./wallet";
import { mayPlay } from "./limits";

/**
 * The next bell a fight can still take. Ten seconds for a passkey tap and the ledger it lands in, twenty for Talos, who
 * took at most fifteen in 22 fights (TESTING.md).
 */
export const LEAD = JOIN_LEAD + 30;
/** A bet in a room stops a moment before the house does, so an empty side can still get its answer. */
export const BET_LEAD = JOIN_LEAD + 20;

/** The two bells of a fight opened now. */
export const nextBell = (now: number, rounds = 1, lead = LEAD) => {
  const start = nextBoundary(lead, now);
  return { start, end: start + rounds * RESOLUTION };
};

export const sideOf = (symbol: string, up: boolean): Side => ({ market: { feed: market(symbol).feed, symbol }, up });

export interface Terms {
  a: Side;
  /** Left out: the challenger picks their coin and call. */
  b?: Side;
  /** XLM each. */
  stake: number;
  rounds: number;
  /** Only this account may take the other corner. */
  invited?: string;
  /** Keep the corner for a friend; the house steps in 40 s before it closes if they don't. */
  hold?: boolean;
}

/** `stay` keeps the page where it is, for a challenge made inside a chat. */
export function useOpenClash(stay = false) {
  const w = useWallet();
  const nav = useNavigate();
  return async (t: Terms, who = w.address) => {
    if (!who) throw new Error("Make your passkey account first.");
    await mayPlay(xlmToStroops(t.stake));
    const tx = await agon.clash.open({ creator: who, a: t.a, b: t.b, stake: xlmToStroops(t.stake), startTs: nextBoundary(LEAD), rounds: t.rounds, invited: t.invited });
    // Told before it opens, or a house bot would take the friend's corner within seconds.
    const expected = BigInt(resultOf<bigint>(tx));
    if (t.hold) await api.hold("clash", expected).catch(() => undefined);
    const id = BigInt(await w.sendNew(tx, (n) => `Opened fight #${n}: ${t.a.market.symbol} ${t.a.up ? "up" : "down"}, ${t.stake} XLM`));
    if (t.hold && id !== expected) await api.hold("clash", id).catch(() => undefined);
    if (!stay) nav(`/clash/${id}`);
    return id;
  };
}

/** The same fight again, seen from one of its two corners. */
export function rematchTerms(c: Clash, me: string): Terms | null {
  if (!c.joiner || (me !== c.creator && me !== c.joiner)) return null;
  const mine = me === c.creator;
  return { a: mine ? c.a : c.b, b: mine ? c.b : c.a, stake: Number(c.stake) / 1e7, rounds: c.rounds, invited: mine ? c.joiner : c.creator };
}
