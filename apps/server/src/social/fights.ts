/** Around the fights: stickers thrown in a live one, and the week's best squads. */
import { RESOLUTION, type Podium, type SocialActions } from "@dohyo/sdk";
import { apart, art, chainId, nameOf, only, type Commit, type Context } from "./context.ts";
import { refuse } from "./errors.ts";
import type { ClashFact } from "./facts.ts";
import { listing } from "./squads.ts";

/** How long after the closing bell the watchers may go on: Reflector's price takes about that long. */
const AFTER = 120;

/** Which corner somebody throws from: their own, their vault's, or none when they only watch. */
function cornerOf(x: Context, c: ClashFact, who: string): 0 | 1 | null {
  const holds = (side: string | null) => side === who || !!x.facts.squadOfVault(side)?.members.some((m) => m.address === who);
  return holds(c.creator) ? 0 : holds(c.joiner) ? 1 : null;
}

export function taunt(x: Context, viewer: string, b: SocialActions["taunt.throw"]["in"]): Commit<{ ok: true }> {
  only(b, ["clash", "sticker"]);
  const c = x.facts.clashes.get(chainId(b.clash, "A fight")) ?? refuse("NOT_FOUND", "There is no such fight.");
  const sticker = art(b.sticker, "That sticker");
  if (!sticker.includes("/")) refuse("BAD_INPUT", "That sticker isn't one of the app's own.");
  return () => {
    const now = Date.now();
    if (!c.joiner || now / 1000 < c.startTs || now / 1000 > c.startTs + c.rounds * RESOLUTION + AFTER) refuse("NOT_ALLOWED", "Stickers fly only while the fight is on.");
    x.bus.flash(`clash:${c.id}`, { type: "taunt", clash: c.id, who: viewer, name: nameOf(x, viewer), side: cornerOf(x, c, viewer), sticker, at: now }, (to) => !to || !apart(x, to, viewer));
    return { ok: true };
  };
}

/** The three squads whose vaults won most in this season's week. The week and the wins are the contracts'. */
export async function podium(x: Context, viewer: string | null): Promise<Podium> {
  const week = await x.feed?.week();
  if (!week) return refuse("CHAIN_DOWN", "Stellar testnet isn't answering, so this week can't be counted right now.", { retryAfter: 5 });
  const wins = new Map<string, number>();
  for (const c of x.facts.clashes.values()) {
    const s = c.status === "Settled" && c.settledAt >= week.from && c.settledAt < week.to ? x.facts.squadOfVault(c.winner) : undefined;
    if (s) wins.set(s.id, (wins.get(s.id) ?? 0) + 1);
  }
  const squads = [...wins].map(([id, weekWins]) => ({ ...listing(x, id, viewer), weekWins }));
  return { ...week, squads: squads.sort((a, b) => b.weekWins - a.weekWins || b.facts.warsWon - a.facts.warsWon || Number(a.id) - Number(b.id)).slice(0, 3) };
}
