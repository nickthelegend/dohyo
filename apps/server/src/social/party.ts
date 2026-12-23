/**
 * "Closest", the game a squad plays together from its channel. Points only, never XLM: nothing here touches a contract.
 * The table lives in memory and moves by `tick`; the database keeps its last state, for the card in the channel.
 */
import { randomInt } from "node:crypto";
import { PARTY, PARTY_COINS, SOCIAL_LIMITS, type Party, type PartyCard, type PartyRound, type SocialActions } from "@dohyo/sdk";
import type { Conn } from "./bus.ts";
import { keep } from "./cards.ts";
import { mayRead, mustRead, scopeOf } from "./chat.ts";
import { abs, decimal, units, type Prices } from "./coinbase.ts";
import { nameOf, only, type Commit, type Context } from "./context.ts";
import { refuse } from "./errors.ts";

/** A closed page is given this long to come back. */
const GONE = 10_000;
/** After a bell, Coinbase gets a moment to list the trades before it, and this many tries. */
const SETTLE = 700;
const TRIES = 3;
/** Tables at the same time on this server: each asks Coinbase a few times a minute. */
const MOST = 40;

interface Table {
  p: Party;
  /** This round's lines, by player. Nobody is told before all are locked. */
  lines: Map<string, bigint>;
  /** Since when somebody's page is closed. */
  gone: Map<string, number>;
  coins: string[];
  /** A price is being asked for. */
  busy: Promise<void> | null;
  /** When the next round may open. */
  next: number;
}

const seat = (p: Party, who: string) => p.players.find((q) => q.address === who);
const round = (p: Party) => p.rounds.at(-1);

/** Three times what the coin usually does in half a minute, so that a finger's width means the same on every phone. */
export function bandOf(from: bigint, minutes: bigint[]): bigint {
  const usual = minutes.reduce((a, b) => a + b, 0n) / BigInt(minutes.length);
  const band = (usual * 3n * 7071n) / 10_000n; // half a minute moves about a minute's move / √2
  const least = from / 5_000n; // a coin that stands still gets a chart too: 0.02% each way
  return band > least ? band : least;
}
/** Closest first. Equally close lines share the better points, and the place after them stays empty. */
export function score(lines: Map<string, bigint>, price: bigint): { who: string; price: bigint; off: bigint; points: number }[] {
  const all = [...lines].map(([who, at]) => ({ who, price: at, off: abs(at - price) })).sort((a, b) => (a.off < b.off ? -1 : a.off > b.off ? 1 : 0));
  return all.map((l) => ({ ...l, points: PARTY.points[all.filter((o) => o.off < l.off).length] ?? 0 }));
}

export class Parties {
  private readonly tables = new Map<string, Table>();
  constructor(
    private readonly x: Context,
    private readonly prices: Prices,
    /** Shuffles the coins. */
    private readonly pick: (n: number) => number = (n) => randomInt(n),
  ) {}

  /** Games that were on when the server stopped can't go on: their lines were only in memory. */
  leftOpen() {
    for (const { id } of this.x.db.all<{ id: number }>("SELECT id FROM parties WHERE state IN ('lobby', 'on')")) {
      const p = this.kept(String(id))!;
      this.end({ p, lines: new Map(), gone: new Map(), coins: [], busy: null, next: 0 }, "off", "The server started again, so this game broke off.");
    }
  }

  private kept(id: string): Party | undefined {
    const r = this.x.db.get<{ party: string }>("SELECT party FROM parties WHERE id = ?", Number(id));
    return r && (JSON.parse(r.party) as Party);
  }
  private find(id: string): Party | undefined {
    return this.tables.get(id)?.p ?? this.kept(id);
  }

  /** The table, for whoever may read its channel. Your own line is only in the answer to you. */
  read(id: string, viewer: string | null): Party {
    const p = this.find(id);
    if (!p || !mayRead(this.x, p.channel, viewer)) return refuse("NOT_FOUND", viewer ? "There is no such game, or it isn't your squad's." : "Sign in to see your squad's games.");
    const mine = viewer ? this.tables.get(id)?.lines.get(viewer) : undefined;
    const all = this.seen(p);
    return mine === undefined ? all : { ...all, rounds: [...p.rounds.slice(0, -1), { ...round(p)!, mine: decimal(mine) }] };
  }
  /** As everybody sees it: nobody's line before all are locked. */
  private seen(p: Party): Party {
    return { ...p, players: p.players.map((q) => ({ ...q, name: nameOf(this.x, q.address) })) };
  }
  card(id: string): PartyCard | undefined {
    const p = this.find(id);
    if (!p) return undefined;
    const best = Math.max(0, ...p.players.map((q) => q.points));
    return {
      kind: "party", id, channel: p.channel, host: p.host, state: p.state, ...(p.why ? { why: p.why } : {}),
      players: p.players.map((q) => ({ address: q.address, name: nameOf(this.x, q.address), points: q.points })),
      winners: p.state === "over" && best > 0 ? p.players.filter((q) => q.points === best).map((q) => q.address) : [],
    };
  }

  /** Tells the channel's readers, and keeps what the card shows. */
  private tell(t: Table, card = false) {
    const { x } = this;
    if (card) {
      const save = () => {
        x.db.run("UPDATE parties SET state = ?, party = ? WHERE id = ?", t.p.state, JSON.stringify(t.p), Number(t.p.id));
        for (const m of x.db.all<{ id: number }>("SELECT id FROM messages WHERE card = ?", keep({ kind: "party", id: t.p.id }))) x.bus.publish(scopeOf(t.p.channel), { type: "card", channel: t.p.channel, id: m.id });
      };
      x.db.tx(save);
      x.bus.flush();
    }
    x.bus.flash(scopeOf(t.p.channel), { type: "party", party: this.seen(t.p) });
  }

  /* ---- moves ---- */

  open(viewer: string, b: SocialActions["party.open"]["in"]): Commit<Party> {
    const { x } = this;
    only(b, ["channel"]);
    const c = mustRead(x, b.channel, viewer);
    if (c.kind !== "squad") return refuse("BAD_INPUT", "This game is played in a squad's channel.");
    return () => {
      mustRead(x, c.id, viewer);
      for (const t of this.tables.values()) {
        if (t.p.channel === c.id) refuse("NOT_ALLOWED", "A game is on in this channel. Join that one.");
        if (seat(t.p, viewer)) refuse("NOT_ALLOWED", "You're at another table. Leave it first.");
      }
      if (this.tables.size >= MOST) refuse("SLOW_DOWN", "Too many games are on right now. Try again in a few minutes.", { retryAfter: 60 });
      const now = Date.now();
      const id = String(x.db.insert("INSERT INTO parties (channel, at, state, party) VALUES (?, ?, 'lobby', '{}')", c.id, now));
      const p: Party = {
        id, squad: c.squad, channel: c.id, host: viewer, state: "lobby", players: [{ address: viewer, name: nameOf(x, viewer), ready: true, here: true, points: 0 }],
        startsAt: null, closesAt: now + PARTY.idle, rounds: [], of: PARTY.rounds,
      };
      x.db.run("UPDATE parties SET party = ? WHERE id = ?", JSON.stringify(p), Number(id));
      // The server says it, not the player: they signed for the game, not for a message.
      const m = x.db.insert("INSERT INTO messages (channel, by, at, text, card, fact) VALUES (?, 'bot', ?, ?, ?, ?)", c.id, now, `${nameOf(x, viewer) || `${viewer.slice(0, 4)}…${viewer.slice(-4)}`} opens a game of Closest.`.slice(0, SOCIAL_LIMITS.text), keep({ kind: "party", id }), `${c.id}|party:${id}`);
      x.bus.publish(scopeOf(c.id), { type: "message", id: m });
      this.tables.set(id, { p, lines: new Map(), gone: new Map(), coins: this.shuffled(), busy: null, next: 0 });
      return p;
    };
  }
  private shuffled(): string[] {
    const left: string[] = [...PARTY_COINS];
    return Array.from({ length: left.length }, () => left.splice(this.pick(left.length), 1)[0]);
  }

  move(id: string, viewer: string, b: Record<string, unknown>, now = Date.now()): Party {
    const { x } = this;
    this.read(id, viewer); // may they?
    const t = this.tables.get(id) ?? refuse("NOT_ALLOWED", "This game is over.");
    const { p } = t;
    const me = seat(p, viewer);
    const [what, ...more] = Object.keys(b);
    if (more.length) return refuse("BAD_INPUT", "One move at a time.");

    if (what === "price") {
      if (!me) return refuse("NOT_ALLOWED", "You aren't in this game.");
      const r = round(p);
      if (!r || r.state !== "pick" || now > r.locksAt + PARTY.grace) return refuse("NOT_ALLOWED", "The lines are locked.");
      const [at, from, band] = [this.line(b.price), units(r.from), units(r.band)];
      if (abs(at - from) > band) refuse("BAD_INPUT", "That line is off the chart.");
      t.lines.set(viewer, at);
      if (!r.locked.includes(viewer)) {
        r.locked.push(viewer);
        this.tell(t);
      }
      return this.read(id, viewer);
    }
    if (what === "leave" && b.leave === true) {
      if (!me) return this.read(id, viewer);
      this.leave(t, viewer);
      return this.read(id, viewer);
    }
    if (p.state !== "lobby") return refuse("NOT_ALLOWED", "It has begun. Watch this one, and join the next.");
    if (what === "join" && b.join === true) {
      if (me) return this.read(id, viewer);
      if (p.startsAt !== null) refuse("NOT_ALLOWED", "It is starting. Watch this one, and join the next.");
      if (p.players.length >= PARTY.most) refuse("NOT_ALLOWED", `All ${PARTY.most} seats are taken.`);
      if ([...this.tables.values()].some((o) => seat(o.p, viewer))) refuse("NOT_ALLOWED", "You're at another table. Leave it first.");
      p.players.push({ address: viewer, name: nameOf(x, viewer), ready: false, here: true, points: 0 });
    } else if (what === "ready" && typeof b.ready === "boolean") {
      if (!me) return refuse("NOT_ALLOWED", "Join first.");
      me.ready = b.ready;
      if (!me.ready) p.startsAt = null;
      else if (p.players.length >= PARTY.least && p.players.every((q) => q.ready)) p.startsAt ??= now + PARTY.countdown;
    } else if (what === "start" && b.start === true) {
      if (p.host !== viewer) return refuse("NOT_ALLOWED", "Whoever opened the game starts it.");
      const ready = p.players.filter((q) => q.ready);
      if (ready.length < PARTY.least) refuse("NOT_ALLOWED", `It takes ${PARTY.least} who are ready.`);
      if (!me?.ready) refuse("NOT_ALLOWED", "Say that you're ready first.");
      p.players = ready;
      p.startsAt ??= now + PARTY.countdown;
    } else return refuse("BAD_INPUT", "There is no such move.");
    p.closesAt = now + PARTY.idle;
    this.tell(t, true);
    return this.read(id, viewer);
  }
  private line(price: unknown): bigint {
    try {
      return units(String(price));
    } catch {
      return refuse("BAD_INPUT", "A line is a price, like 0.1117.");
    }
  }
  /** In the lobby the seat is free again. Later the points stay, and the chair is empty. */
  private leave(t: Table, who: string) {
    const { p } = t;
    if (p.state === "on") {
      seat(p, who)!.here = false;
      t.gone.set(who, 0);
      if (p.players.every((q) => !q.here)) return this.end(t, "off", "Everybody left.");
      return this.tell(t);
    }
    p.players = p.players.filter((q) => q.address !== who);
    if (!p.players.length) return this.end(t, "off", "Everybody left.");
    if (p.host === who) p.host = p.players[0].address;
    if (p.players.length < PARTY.least) p.startsAt = null;
    this.tell(t, true);
  }
  private end(t: Table, state: "over" | "off", why?: string) {
    Object.assign(t.p, { state, startsAt: state === "off" && !t.p.rounds.length ? null : t.p.startsAt, ...(why ? { why } : {}) });
    this.tables.delete(t.p.id);
    this.tell(t, true);
  }

  /* ---- time ---- */

  /** Moves every table on. Called a few times a second; costs nothing while there is none. */
  tick(now = Date.now()) {
    if (!this.tables.size) return;
    const open = new Set([...this.x.bus.conns.values()].flatMap((c: Conn) => c.viewer?.address ?? []));
    for (const t of [...this.tables.values()]) this.step(t, now, open);
  }
  /** What is being asked of Coinbase now. */
  async settled() {
    await Promise.all([...this.tables.values()].map((t) => t.busy));
  }

  private step(t: Table, now: number, open: Set<string>) {
    const { p } = t;
    this.look(t, now, open);
    if (!this.tables.has(p.id)) return;
    const r = round(p);
    if (p.state === "lobby") {
      if (p.startsAt !== null && now >= p.startsAt) {
        p.state = "on";
        t.next = 0;
        this.tell(t, true);
      } else if (p.startsAt === null && now >= p.closesAt) return this.end(t, "off", "Nobody started it.");
      else return;
    }
    if (t.busy) return;
    if (r?.state === "pick" && now > r.locksAt + PARTY.grace) {
      Object.assign(r, { state: "run", lines: [...t.lines].map(([who, at]) => ({ who, price: decimal(at) })) });
      this.tell(t);
    } else if (r?.state === "run" && now >= r.endsAt + SETTLE) this.ask(t, () => this.decide(t, r));
    else if ((!r || r.state === "done" || r.state === "void") && now >= t.next) {
      if (p.rounds.length === PARTY.rounds) this.end(t, "over");
      else this.ask(t, () => this.begin(t));
    }
  }
  /** Who still has a page open. Somebody who walked away from the lobby isn't ready any more. */
  private look(t: Table, now: number, open: Set<string>) {
    const { p } = t;
    let changed = false;
    for (const q of p.players) {
      if (t.gone.get(q.address) === 0) continue; // left
      if (open.has(q.address)) t.gone.delete(q.address);
      else if (!t.gone.has(q.address)) t.gone.set(q.address, now);
      const here = !t.gone.has(q.address) || now - t.gone.get(q.address)! < GONE;
      if (q.here === here) continue;
      q.here = here;
      changed = true;
      if (!here && p.state === "lobby") Object.assign(q, { ready: false }), (p.startsAt = null);
    }
    if (!changed) return;
    if (p.state === "on" && p.players.every((q) => !q.here)) return this.end(t, "off", "Everybody left.");
    this.tell(t);
  }
  private ask(t: Table, fn: () => Promise<void>) {
    t.busy = fn()
      .catch((e) => {
        console.error(`[social] party ${t.p.id}:`, e);
        if (this.tables.has(t.p.id)) this.end(t, "off", "This game broke on the server.");
      })
      .finally(() => (t.busy = null));
  }

  /** Opens the next round on the next coin that has a price. */
  private async begin(t: Table) {
    const { p } = t;
    for (let i = 0; i < TRIES; i++) {
      const symbol = t.coins.shift()!;
      t.coins.push(symbol);
      let from: string | null, minutes: bigint[];
      try {
        [from, minutes] = await Promise.all([this.prices.at(symbol, Date.now()), this.prices.minutes(symbol, Date.now())]);
      } catch (e) {
        console.error(`[social] party ${p.id}, ${symbol}: ${(e as Error).message}`);
        continue;
      }
      if (!this.tables.has(p.id)) return;
      if (from === null) continue;
      const now = Date.now();
      t.lines.clear();
      p.rounds.push({
        n: p.rounds.length + 1, symbol, state: "pick", opensAt: now, locksAt: now + PARTY.pick, endsAt: now + PARTY.pick + PARTY.run,
        from, band: decimal(bandOf(units(from), minutes)), locked: [], lines: [],
      });
      return this.tell(t);
    }
    if (!this.tables.has(p.id)) return;
    const why = "Coinbase isn't answering, so there are no prices to play with.";
    this.end(t, p.rounds.some((r) => r.state === "done") ? "over" : "off", why);
  }
  /** The last trade at or before the end decides. Without it nobody gets points. */
  private async decide(t: Table, r: PartyRound) {
    let price: string | null = null;
    for (let i = 0; i < TRIES && price === null; i++) {
      try {
        price = await this.prices.at(r.symbol, r.endsAt);
        if (price === null) break;
      } catch (e) {
        console.error(`[social] party ${t.p.id}, ${r.symbol}: ${(e as Error).message}`);
      }
    }
    if (!this.tables.has(t.p.id)) return;
    if (price === null) Object.assign(r, { state: "void", why: "Coinbase didn't answer, so this round doesn't count." });
    else {
      const lines = score(t.lines, units(price));
      Object.assign(r, { state: "done", price, lines: lines.map((l) => ({ who: l.who, price: decimal(l.price), off: decimal(l.off), points: l.points })) });
      for (const l of lines) seat(t.p, l.who)!.points += l.points;
    }
    t.next = Date.now() + PARTY.show;
    this.tell(t, true);
  }
}
