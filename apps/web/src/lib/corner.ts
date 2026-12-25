/** An open corner: how long it is kept for a person, when a house bot takes it, and what a friend reads who comes too late. */
import { StrKey } from "@stellar/stellar-sdk";
import { FRIEND_LEAD, JOIN_LEAD, type Clash, type Royale } from "@dohyo/sdk";
import { houseName, scriptedKind } from "./demo";
import type { House } from "./server";

/**
 * The next bell a fight can still take. Ten seconds for a passkey tap and the ledger it lands in, twenty for Talos, who
 * took at most fifteen in 22 fights (TESTING.md).
 */
export const LEAD = JOIN_LEAD + 30;
/** A house bot answers in seconds; everybody else gets a link first, and time to open it. */
export const leadFor = (invited?: string) => (houseName(invited) ? LEAD : FRIEND_LEAD);
/**
 * Whether a house bot takes this corner or seat if nobody comes. Until the server has said how its bots are, the page
 * counts on them: it promises a friend too little time rather than too much.
 */
export const botComes = (house: Pick<House, "ready" | "maxStake"> | undefined, stake: bigint, invited?: string | null) =>
  !invited && house?.ready !== false && (house?.maxStake === undefined || stake <= BigInt(house.maxStake));
/** The same for a royale: a seat is free, and one of our bots isn't sitting yet. */
export const botsSit = (house: Pick<House, "ready" | "maxStake" | "bots"> | undefined, r: Pick<Royale, "stake" | "max_players" | "entries">) =>
  r.entries.length < r.max_players && botComes(house, r.stake) && !(house && house.bots.every((b) => r.entries.some((e) => e.player === b.address)));
/** After its first bell a link may still be an hour old. Whoever comes later found the fight in a list, and the challenger has gone. */
export const LINK_FOR = 3_600;
/**
 * Why a friend who followed a link can't take the corner any more, in one line. Undefined for the two in it, while it is
 * open, for an account of our own scripts, which nobody sits at, and when the link is too old to have been a friend's.
 */
export function missed(c: Pick<Clash, "creator" | "joiner" | "invited" | "start_ts">, ph: string, now: number, me?: string | null): string | undefined {
  if (me === c.creator || (me && me === c.joiner) || scriptedKind(c.creator) || now > Number(c.start_ts) + LINK_FOR) return undefined;
  // Before the bell only the challenger can have ended it; after it the keeper sends the stake back.
  if (ph === "cancelled" && now < Number(c.start_ts)) return "They called it off.";
  if (ph === "expired" || ph === "cancelled") return "Nobody joined in time.";
  // Whoever picked the bot themselves didn't lose a corner to it.
  return houseName(c.joiner) && c.invited !== c.joiner ? "A bot took this corner." : undefined;
}
/** The fight a friend came too late for, from their side: their coin and call, the same stake and length, against whoever sent the link. */
export function insteadOf(c: Pick<Clash, "a" | "b" | "b_open" | "joiner" | "creator">) {
  const theirs = c.a;
  const mine = c.b_open && !c.joiner ? { market: c.a.market, up: !c.a.up } : c.b;
  return { mine, theirs, rival: c.creator };
}
/** The one account a fight is meant for: a valid address, and not one's own. Undefined for anything else, and then nothing may be sent: a fight without it is open to everybody. */
export function oneAddress(typed: string, me?: string | null): string | undefined {
  const a = typed.trim();
  return a !== me && (StrKey.isValidContract(a) || StrKey.isValidEd25519PublicKey(a)) ? a : undefined;
}
