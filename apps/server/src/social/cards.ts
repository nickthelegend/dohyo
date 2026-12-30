/** Cards: a sender names a thing, and the server says what the chain says about it. */
import { canonical, squadLevel, type Card, type CardRef, type CardSide, type ClashCard, type SquadBrief } from "@dohyo/sdk";
import { account, chainId, count, nameOf, only, type Context } from "./context.ts";
import type { BetFact, ClashFact, SideFact } from "./facts.ts";
import { refuse } from "./errors.ts";
import { describeVote } from "./votes.ts";

const missing = (what: string): never => refuse("NOT_ON_CHAIN", `${what} isn't on the Stellar testnet contract, so it can't be shown.`);

/** Checks that a card's subject exists, asking testnet if this server hasn't seen it, and returns the reference to keep. */
export async function checkCard(x: Context, ref: unknown, where: { squad?: string }): Promise<CardRef> {
  const r = (typeof ref === "object" && ref !== null ? ref : {}) as Record<string, unknown>;
  const offline = () => refuse("CHAIN_DOWN", "Stellar testnet isn't answering, so this can't be checked right now.", { retryAfter: 5 });
  switch (r.kind) {
    case "clash": {
      only(r, ["kind", "id"]);
      const id = chainId(r.id, "A fight");
      if (!x.facts.clashes.has(id) && !(x.feed ? await x.feed.clash(id) : offline())) missing(`Fight #${id}`);
      return { kind: "clash", id };
    }
    case "royale": {
      only(r, ["kind", "id"]);
      const id = chainId(r.id, "A royale");
      if (!x.facts.royales.has(id) && !(x.feed ? await x.feed.royale(id) : offline())) missing(`Royale #${id}`);
      return { kind: "royale", id };
    }
    case "bet": {
      only(r, ["kind", "room", "lockTs", "player"]);
      const [room, lockTs, player] = [count(r.room, "A room"), count(r.lockTs, "A round"), account(r.player)];
      if (!x.facts.bet(room, lockTs, player) && !(x.feed ? await x.feed.bet(room, lockTs, player) : offline())) missing("That bet");
      if (!x.facts.rooms.has(room)) await x.feed?.room(room);
      return { kind: "bet", room, lockTs, player };
    }
    case "squad": {
      only(r, ["kind", "id"]);
      const id = chainId(r.id, "A squad");
      if (!x.facts.squads.has(id) && !(x.feed ? await x.feed.squad(id) : offline())) missing(`Squad #${id}`);
      return { kind: "squad", id };
    }
    case "vote": {
      only(r, ["kind", "squad", "id"]);
      const squad = chainId(r.squad, "A squad");
      if (where.squad !== squad) refuse("NOT_ALLOWED", "A squad's votes can only be shown in its own channels.");
      if (!x.votes().some((v) => v.id === r.id && v.squad === squad)) refuse("NOT_FOUND", "There is no such vote.");
      return { kind: "vote", squad, id: String(r.id) };
    }
  }
  return refuse("BAD_INPUT", "There is no such card.");
}

/** How a reference is kept: always the same text for the same thing, so its messages can be found when it changes. */
export const keep = (ref: CardRef) => canonical(ref);

export function brief(x: Context, id: string): SquadBrief {
  const s = x.db.get<{ crest: string; banner: string }>("SELECT crest, banner FROM squads WHERE id = ?", id);
  const squad = x.facts.squads.get(id);
  return { id, name: squad?.name ?? "", secondKey: squad?.secondKey, crest: s?.crest ?? "", banner: s?.banner ?? "", level: squadLevel(x.facts.record(id)).level };
}

const RESOLUTION = 300;
function sideOf(x: Context, player: string | null, s: SideFact, over: boolean, open = false): CardSide {
  return { player, name: player ? nameOf(x, player) : "", symbol: open ? "" : s.symbol, up: s.up, ...(over ? { start: s.start, end: s.end, score: s.score } : {}) };
}
export function clashCard(x: Context, c: ClashFact, now = Date.now()): ClashCard {
  const over = c.status === "Settled" || c.status === "Refunded";
  const war = x.facts.warOf(c);
  const technique = x.bouts.technique(c.id);
  return {
    kind: "clash", id: c.id, status: c.status === "Matched" && now / 1000 >= c.startTs ? "Live" : c.status, stake: c.stake,
    startTs: c.startTs, endTs: c.startTs + c.rounds * RESOLUTION, rounds: c.rounds,
    a: sideOf(x, c.creator, c.a, over), b: sideOf(x, c.joiner, c.b, over, c.bOpen && !c.joiner),
    invited: c.invited, winner: c.winner, stale: c.stale, ...(technique ? { technique } : {}), ...(war ? { war: { a: brief(x, war.a.id), b: brief(x, war.b.id) } } : {}),
  };
}
function betCard(x: Context, b: BetFact): Card {
  const room = x.facts.rooms.get(b.room);
  return { kind: "bet", room: b.room, roomName: room?.name ?? "", symbol: room?.symbol ?? "", lockTs: b.lockTs, endTs: b.lockTs + (room?.period ?? RESOLUTION), player: b.player, up: b.up, amount: b.amount, payout: b.payout, status: b.status, won: b.won, checkedAt: x.facts.checkedAt };
}

/** A card as it is now, or undefined if its subject is no longer known. */
export function writeCard(x: Context, ref: CardRef): Card | undefined {
  const checkedAt = x.facts.checkedAt;
  switch (ref.kind) {
    case "clash": {
      const c = x.facts.clashes.get(ref.id);
      return c && { ...clashCard(x, c), checkedAt };
    }
    case "royale": {
      const r = x.facts.royales.get(ref.id);
      return r && { kind: "royale", id: r.id, status: r.status, stake: r.stake, startTs: r.startTs, players: r.players.length, maxPlayers: r.maxPlayers, winner: r.winner, checkedAt };
    }
    case "bet": {
      const b = x.facts.bet(ref.room, ref.lockTs, ref.player);
      return b && betCard(x, b);
    }
    case "squad": {
      if (!x.facts.squads.has(ref.id)) return undefined;
      const f = x.facts.record(ref.id);
      return { kind: "squad", ...brief(x, ref.id), balance: f.balance, wins: f.wins, losses: f.losses, checkedAt };
    }
    case "party":
      return ((c) => c && { ...c, checkedAt: Date.now() })(x.parties.card(ref.id));
    case "vote": {
      const v = x.votes().find((p) => p.id === ref.id && p.squad === ref.squad);
      return v && { kind: "vote", squad: v.squad, id: v.id, summary: describeVote((a) => nameOf(x, a), v.auth), signers: v.signers, needed: 2, needsTwo: v.needsTwo, status: v.status, hash: v.hash, error: v.error, checkedAt };
    }
  }
}
