/**
 * The fights with somebody in them, apart from those that house bots fought among themselves.
 *
 * The bots can fight each other around the clock. That must never look like use, and it would push everybody else's
 * fights out of any list short enough to read. Every server has bots of its own on the same contracts, and the Season
 * contract's register knows them all: a bot declares itself before its first fight, so one look at an account is enough.
 */
import type { ClashFact } from "./social/facts.ts";

export interface FightCounts {
  /** At least one corner isn't a house bot. */
  others: number;
  /** Bot against bot. */
  bots: number;
  /** Who fought the newest of the others, without the bots among them: a page can't know every server's bots by itself. */
  newest: string[][];
}
/** As many addresses as one read of the register takes. */
const AT_ONCE = 40;
/** The most fights in one answer. */
export const MOST = 400;

export class Fights {
  /** What the register calls an account, null for whoever isn't a bot. */
  private readonly bots = new Map<string, string | null>();
  private last: { at: number; is: Promise<{ others: ClashFact[]; bots: number }> } | undefined;
  constructor(
    private readonly all: () => Iterable<ClashFact>,
    /** The register's names for these accounts, null for whoever isn't a bot. */
    private readonly names: (who: string[]) => Promise<(string | null)[]>,
    private readonly fresh = 10_000,
  ) {}

  async counts(): Promise<FightCounts> {
    const { others, bots } = await this.sorted();
    return { others: others.length, bots, newest: others.slice(0, 20).map((c) => [c.creator, c.joiner ?? ""].filter((a) => a && !this.bots.get(a))) };
  }

  /** The fights of one account, a bot's too. Without one, everybody's but the bots' own. Newest first. */
  async list(who?: string): Promise<ClashFact[]> {
    const list = who ? newestFirst([...this.all()].filter((c) => c.creator === who || c.joiner === who)) : (await this.sorted()).others;
    return list.slice(0, MOST);
  }

  /** The bot's name if a fighter is one, on this server or another. It has to have fought or opened a fight. */
  async bot(address: string): Promise<string | null> {
    if (address.startsWith("G") && !this.bots.has(address)) await this.sorted();
    return this.bots.get(address) ?? null;
  }

  /** Done at most every ten seconds, however many ask. It fails when the register can't be read: a guess would mix the two. */
  private sorted() {
    if (this.last && Date.now() - this.last.at < this.fresh) return this.last.is;
    const is = this.sort();
    this.last = { at: Date.now(), is };
    is.catch(() => this.last?.is === is && (this.last = undefined));
    return is;
  }
  private async sort() {
    const all = newestFirst([...this.all()]);
    // A bot has a plain key. A passkey account or a squad's vault is a contract, so nobody has to ask.
    const asks = [...new Set(all.flatMap((c) => [c.creator, c.joiner ?? ""]))].filter((a) => a.startsWith("G") && !this.bots.has(a));
    for (let i = 0; i < asks.length; i += AT_ONCE) {
      const part = asks.slice(i, i + AT_ONCE);
      (await this.names(part)).forEach((name, n) => this.bots.set(part[n], name || null));
    }
    const bot = (a: string | null) => !a || !!this.bots.get(a);
    const others = all.filter((c) => !bot(c.creator) || !bot(c.joiner));
    return { others, bots: all.length - others.length };
  }
}
const newestFirst = (list: ClashFact[]) => list.sort((p, q) => Number(q.id) - Number(p.id));
