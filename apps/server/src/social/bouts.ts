/**
 * How each fight was won, worked out once and kept, so that everybody sees the same. The rules are the SDK's (bout.ts):
 * this brings them the minutes between the two bells from Coinbase, the size of the ring from Reflector's last day, and
 * the winner and the scores from the contract. It never decides who won and nothing is paid by it.
 */
import { PULL, RESOLUTION, SEASON, cardOf, coinbaseProduct, fightPath, pullOf, technique, type Bout, type Day, type TechniqueId, type Tournament } from "@dohyo/sdk";
import type { Prices } from "./coinbase.ts";
import type { Context } from "./context.ts";
import type { ClashFact } from "./facts.ts";
import { levelOf } from "./goals.ts";

/** Seconds after a bell until Coinbase has the minute before it. */
const FIRST_LOOK = 5;
/** A coin may have had no trade in its last minute. From then on that is what it means when it's missing. */
const LAST_MINUTE = 120;
/** Without a measurement for this long, the ring has its usual size. */
const UNMEASURED = 600;

const endOf = (c: ClashFact) => c.startTs + c.rounds * RESOLUTION;
/** The contracts' scores are parts of a billion. */
const percent = (score: string) => Number(score) / 1e7;

interface Row {
  pull: number | null;
  technique: TechniqueId | null;
}

export class Bouts {
  /** Won fights that nobody has looked at yet, and when to try again, in milliseconds. */
  private readonly todo = new Map<string, number>();
  private busy: Promise<void> | null = null;
  private failed = 0;
  private restUntil = 0;
  private stopped = false;

  /** `told` is called when a fight has its technique. */
  constructor(
    private readonly x: Context,
    private readonly prices: Prices,
    private readonly days: () => ReadonlyMap<string, Day> | null,
    private readonly told: (clash: string) => void,
  ) {
    for (const c of x.facts.clashes.values()) this.met(c);
  }
  stop() {
    this.stopped = true;
  }

  /** A fight as it is now. */
  met(c: ClashFact) {
    if (c.status === "Settled" && c.winner && !this.technique(c.id) && !this.todo.has(c.id)) this.todo.set(c.id, 0);
  }

  private row(clash: string) {
    return this.x.db.get<Row>("SELECT pull, technique FROM bouts WHERE clash = ?", clash);
  }
  technique(clash: string): TechniqueId | null {
    return this.row(clash)?.technique ?? null;
  }
  of(c: ClashFact): Bout {
    return { clash: c.id, pull: this.pull(c), technique: this.technique(c.id), counted: this.x.facts.scored.get(c.id)?.counted ?? null, looks: { a: levelOf(this.x, c.creator), b: levelOf(this.x, c.joiner) } };
  }

  /** The size of a fight's ring. Whoever asks first fixes it: the measurement moves every hour, and a ring must not. */
  private pull(c: ClashFact): number | null {
    const had = this.row(c.id)?.pull;
    if (had) return had;
    const days = this.days();
    if (!c.joiner || (!days && Date.now() / 1000 < endOf(c) + UNMEASURED)) return null;
    const alone = c.a.symbol === c.b.symbol;
    const [a, b] = [days?.get(c.a.symbol), days?.get(c.b.symbol)];
    const pull = (a && b && pullOf(a, alone ? null : b, c.rounds, c.a.up === c.b.up)) || PULL;
    this.x.db.run("INSERT INTO bouts (clash, pull) VALUES (?, ?) ON CONFLICT (clash) DO UPDATE SET pull = excluded.pull", c.id, pull);
    return pull;
  }

  /** Every second: looks at one more fight, the newest first. */
  tick(now = Date.now()) {
    if (this.busy || this.stopped || now < this.restUntil) return;
    const due = [...this.todo].flatMap(([id, at]) => (at <= now ? (this.x.facts.clashes.get(id) ?? []) : []));
    const c = due.reduce<ClashFact | null>((x, y) => (x && x.startTs >= y.startTs ? x : y), null);
    if (!c) return;
    this.busy = this.look(c, now).then(
      () => void (this.failed = 0),
      (e: Error) => {
        // Coinbase keeps its minutes for years, so the fights can wait until it answers.
        this.restUntil = Date.now() + Math.min(300_000, 5_000 * 2 ** this.failed++);
        if (this.failed === 1) console.error("[social] how fights were won has to wait:", e.message.slice(0, 200));
      },
    ).finally(() => (this.busy = null));
  }
  /** When what it is doing is done. */
  async settled() {
    await this.busy;
  }

  private async look(c: ClashFact, now: number) {
    const end = endOf(c);
    const pull = this.pull(c);
    if (pull === null || now / 1000 < end + FIRST_LOOK) return void this.todo.set(c.id, now + 5_000);
    const [p, q] = [coinbaseProduct(c.a.symbol), coinbaseProduct(c.b.symbol)];
    let path: number[] | null = null;
    if (p && q) {
      const minutes = (product: string) => this.prices.between(product, c.startTs - RESOLUTION, end - 60);
      const a = await minutes(p);
      const b = p === q ? a : await minutes(q);
      if (this.stopped) return;
      if (now / 1000 < end + LAST_MINUTE && [a, b].some((rows) => rows.at(-1)?.t !== end - 60)) return void this.todo.set(c.id, now + 5_000);
      path = fightPath({ rows: a, up: c.a.up, score: percent(c.a.score) }, { rows: b, up: c.b.up, score: percent(c.b.score) }, c.startTs, end, pull);
    }
    // Nothing to see it by: the plainest name, and it isn't collected.
    const how = path ? technique(path, c.winner === c.creator ? "a" : "b") : "oshidashi";
    this.x.db.run("UPDATE bouts SET winner = ?, technique = ?, seen = ? WHERE clash = ?", c.winner, how, path ? 1 : 0, c.id);
    this.todo.delete(c.id);
    this.told(c.id);
    this.x.bus.flush();
  }

  /** How often somebody won each way. */
  collected(who: string): Partial<Record<TechniqueId, number>> {
    return Object.fromEntries(this.x.db.all<{ technique: TechniqueId; n: number }>("SELECT technique, COUNT(*) AS n FROM bouts WHERE winner = ? AND seen = 1 GROUP BY technique ORDER BY technique", who).map((r) => [r.technique, r.n]));
  }

  /** This week's fights that the Season contract counted, on cards of fifteen. A draw takes no place. */
  tournament(who: string, now = Date.now()): Tournament | null {
    const { facts, feed } = this.x;
    if (this.x.house().has(who) || (feed && !feed.scored)) return null;
    const week = Math.floor(now / 1000 / SEASON);
    const mine = [...facts.clashes.values()].filter((c) => c.winner && (c.creator === who || c.joiner === who) && facts.scored.get(c.id)?.season === week && facts.scored.get(c.id)!.counted);
    return cardOf(mine.sort((a, b) => endOf(a) - endOf(b) || Number(a.id) - Number(b.id)).map((c) => c.winner === who));
  }
}
