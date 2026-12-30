/**
 * Squad against squad. A squad picks its call and its stake, and waits. Two squads that want the same stake are paired:
 * the one that waited longer gets a vote to open a clash only the other's vault may join, and once that clash is on
 * chain the other gets a vote to join it. Both are ordinary votes: two members sign, or nothing moves.
 *
 * Who is waiting is kept in memory, and only while one of the squad's members has its page open, so nobody is paired
 * with a squad that went home.
 */
import { Agon, JOIN_LEAD, closesAt, market, nextBoundary, returnOf, stroopsToXlm, vaultCall, xlmBalance, type Side, type Tx } from "@dohyo/sdk";
import { refuse } from "./social/errors.ts";
import { THRESHOLD, peopleIn, type VaultSquad } from "./squads.ts";
import type { Proposal, Vote } from "./store.ts";

/** The stakes a squad can wait for. A short list, so two squads find each other. */
export const STAKES = [1, 2, 5, 10];
const XLM = 10_000_000n;
/** A squad is gone when none of its members has asked for this long. A hidden browser tab may ask only once a minute. */
const GONE_MS = 90_000;
/** Seconds a squad gets to sign its vote: a person plus a house bot, or two people who both have to open the page. */
const SIGN = { bot: 90, people: 300 };

export interface Party {
  squad: VaultSquad;
  side: Side;
  /** The member who asked, and is named on the vote. */
  by: string;
}
export interface Waiting extends Party {
  stake: number;
  since: number;
  seen: number;
}
export interface Pair {
  /** Opens the clash, and joins it. */
  a: Party;
  b: Party;
  stake: number;
  startTs: number;
  /** The vote that is open now. */
  vote?: string;
  clash?: string;
  done?: boolean;
  error?: string;
}
/** What a squad's page shows. */
export interface MatchState {
  waiting?: { symbol: string; up: boolean; stake: number };
  pair?: { rival: { id: string; name: string }; yourTurn: boolean; startTs: number; clash?: string; done?: boolean; error?: string };
}

const call = (s: Side) => `${s.market.symbol} ${s.up ? "up" : "down"}`;
const bell = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16) + " UTC";

/** Why a fight between these two coins would only tie, or null (still.ts). A squad's fight is one round. */
export type Still = (a: string, b: string | null, rounds: number) => string | null;

/** Whether these two can fight: same stake, not the same call, no person sitting in both, and coins that move. */
export function fits(a: Waiting, b: Waiting, isHouse: (who: string) => boolean, still: Still = () => null): boolean {
  return !still(a.side.market.symbol, b.side.market.symbol, 1) && a.stake === b.stake && a.squad.vault !== b.squad.vault && call(a.side) !== call(b.side) && !a.squad.members.some((m) => !isHouse(m) && b.squad.members.includes(m));
}

/** The next two squads to fight, the longest waiting first. */
export function nextPair(list: Waiting[], now: number, isHouse: (who: string) => boolean, still?: Still): [Waiting, Waiting] | null {
  const here = list.filter((w) => now - w.seen < GONE_MS).sort((x, y) => x.since - y.since);
  for (const [i, a] of here.entries()) {
    const b = here.slice(i + 1).find((x) => fits(a, x, isHouse, still));
    if (b) return [a, b];
  }
  return null;
}

export class Matches {
  private waiting = new Map<string, Waiting>();
  /** The newest first. */
  private pairs: Pair[] = [];
  private readonly agon = new Agon();
  constructor(
    private readonly isHouse: (who: string) => boolean,
    /** Puts a vote in a squad's inbox, with this server's own words for it. */
    private readonly ask: (squad: VaultSquad, by: string, call: Vote, words: string) => Promise<Proposal>,
    /** Ends a vote that can't be sent any more. */
    private readonly drop: (id: string, why: string) => void,
    /** Whether a house bot in this squad signs for this stake right after one person. */
    private readonly quick: (squad: VaultSquad, stake: bigint) => Promise<boolean>,
    private readonly still: Still,
  ) {
    setInterval(() => this.expire(), 5_000).unref();
  }

  /** Every squad waiting now, for the squads page. */
  list() {
    return [...this.waiting.values()].filter((w) => Date.now() - w.seen < GONE_MS).map((w) => ({ id: w.squad.id, name: w.squad.name, symbol: w.side.market.symbol, up: w.side.up, stake: w.stake }));
  }

  async wait(squad: VaultSquad, by: string, symbol: string, up: boolean, stake: number) {
    if (peopleIn(squad, this.isHouse).length < THRESHOLD) refuse("NOT_ALLOWED", "This old squad can pay out but cannot fight.");
    if (!STAKES.includes(stake)) refuse("BAD_INPUT", `Pick a stake of ${STAKES.join(", ")} XLM.`);
    if (this.current(squad.id)) refuse("BAD_INPUT", "Your squad already has a rival.");
    const ties = this.still(symbol, null, 1);
    if (ties) refuse("BAD_INPUT", ties);
    const held = await xlmBalance(squad.vault);
    if (held < BigInt(stake) * XLM) refuse("BAD_INPUT", `The vault holds ${stroopsToXlm(held)} XLM. Fund it first.`);
    const side = { market: { feed: market(symbol).feed, symbol }, up };
    const now = Date.now();
    this.waiting.set(squad.id, { squad, side, stake, by, since: now, seen: now });
    await this.pairUp();
  }

  leave(id: string) {
    this.waiting.delete(id);
  }

  /** A squad's state. Asking for it as a member also says that the squad is still here. */
  state(id: string, by?: string): MatchState {
    const w = this.waiting.get(id);
    if (w && by && w.squad.members.includes(by)) w.seen = Date.now();
    // A fight that is set shows until its bell, and one that fell through for ten minutes after it.
    const p = w ? undefined : this.pairs.find((x) => (x.a.squad.id === id || x.b.squad.id === id) && Date.now() / 1000 < x.startTs + (x.error ? 600 : 0));
    const mine = p?.a.squad.id === id;
    const rival = p && (mine ? p.b : p.a).squad;
    return {
      waiting: w && { symbol: w.side.market.symbol, up: w.side.up, stake: w.stake },
      pair: p && rival && { rival: { id: rival.id, name: rival.name }, yourTurn: !p.done && !p.error && mine === !p.clash, startTs: p.startTs, clash: p.clash, done: p.done, error: p.error },
    };
  }

  private current(id: string) {
    return this.pairs.find((p) => !p.done && !p.error && (p.a.squad.id === id || p.b.squad.id === id));
  }

  private async pairUp() {
    const two = nextPair([...this.waiting.values()], Date.now(), this.isHouse, this.still);
    if (!two) return;
    const [a, b] = two;
    this.waiting.delete(a.squad.id);
    this.waiting.delete(b.squad.id);
    const pair: Pair = { a, b, stake: a.stake, startTs: nextBoundary(JOIN_LEAD + 2 * SIGN.people) };
    this.pairs = [pair, ...this.pairs.slice(0, 200)];
    try {
      const quick = await Promise.all([a, b].map((x) => this.quick(x.squad, BigInt(x.stake) * XLM)));
      pair.startTs = nextBoundary(JOIN_LEAD + quick.reduce((n, q) => n + (q ? SIGN.bot : SIGN.people), 0));
      const tx = await this.agon.clash.open({ creator: a.squad.vault, a: a.side, b: b.side, stake: BigInt(a.stake) * XLM, startTs: pair.startTs, rounds: 1, invited: b.squad.vault });
      pair.vote = await this.vote(a, tx, `Open a fight with ${b.squad.name}: your ${call(a.side)} against ${call(b.side)}, ${a.stake} XLM each, bell at ${bell(pair.startTs)}`);
    } catch (e) {
      pair.error = (e as Error).message;
    }
  }

  /** Told about every vote that reached two signatures. */
  async sent(vote: Proposal) {
    const p = this.pairs.find((x) => x.vote === vote.id);
    if (!p) return;
    p.vote = undefined;
    if (vote.status !== "submitted") {
      p.error = vote.error ?? "The network refused the call.";
    } else if (p.clash) {
      p.done = true;
    } else {
      try {
        const id = await returnOf<bigint>(vote.hash!);
        const tx = await this.agon.clash.join(id, p.b.squad.vault, p.b.side);
        p.clash = String(id);
        p.vote = await this.vote(p.b, tx, `Join fight #${id} with ${p.a.squad.name}: your ${call(p.b.side)} against ${call(p.a.side)}, ${p.stake} XLM each, bell at ${bell(p.startTs)}`);
      } catch (e) {
        p.error = (e as Error).message;
      }
    }
  }

  private async vote(who: Party, tx: Tx<unknown>, summary: string): Promise<string> {
    return (await this.ask(who.squad, who.by, vaultCall(tx, who.squad.vault), summary)).id;
  }

  /** Squads that left, and pairs that didn't sign before their fight closed, four minutes ahead of the bell. A stake already in an unjoined clash goes back at the bell. */
  private expire() {
    const now = Date.now();
    for (const [id, w] of this.waiting) if (now - w.seen >= GONE_MS) this.waiting.delete(id);
    for (const p of this.pairs) {
      if (p.done || p.error || now / 1000 < closesAt(p.startTs)) continue;
      p.error = `${(p.clash ? p.b : p.a).squad.name} didn't sign in time.${p.clash ? " The stake goes back at the bell." : ""}`;
      if (p.vote) this.drop(p.vote, "Two members didn't sign in time.");
      p.vote = undefined;
    }
  }
}
