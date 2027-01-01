/**
 * The house bots: Iwao, Kashi and Sugi. Each is an ordinary testnet account with its own XLM, playing
 * through the same public contract calls as anyone else. They play against solo players and can fill one squad seat.
 *
 * - Iwao takes a clash opened through this server within seconds. With an open corner it picks a market and
 *   direction at random; otherwise it takes the side on offer. It never sees anything a player can't.
 * - A clash opened somewhere else may be meant for a friend, and only that server knows. So this house leaves
 *   it alone until just before it closes.
 * - Like everybody, they never open, join or bet later than four minutes before an opening bell (JOIN_LEAD).
 * - They take a Live bout opened through this server at once, unless it is kept for a friend, and pick the coin that rose
 *   most in the last minute and isn't yours. The page says so. One opened somewhere else they leave alone.
 * - They still take a quick bout that somebody opens with an older copy of our SDK. No page offers those any more.
 * - They bet the thinner side of a room round a player has bet on, and fill empty royale seats.
 * - With nobody fighting, Iwao and Kashi put on an exhibition each round, unless testnet storage has become so
 *   dear that a fight nobody asked for would cost more than SHOW_MAX_FEE to open. They stop once nobody has looked for
 *   ten minutes. With DOHYO_HOUSE_ALWAYS_UNTIL they go on until that day, so whoever comes finds a fight that runs.
 * - They hold squad seats when a founder asks, and add their signature after a human member has signed.
 *
 * They declare themselves on the Season contract, which gives them no points and no prizes, and lets every
 * app label them from chain data.
 */
import { randomInt } from "node:crypto";
import type { Keypair } from "@stellar/stellar-sdk";
import {
  Agon, FIGHT_MARKETS, HOLD_UNTIL, JOIN_LEAD, QUICK_COINS, closesAt, networkFee, nextBoundary, openRound, sendWithKeypair, server, spendable, squadBot, statusOf, stroopsToXlm, xlmBalance,
  type Clash, type Handle, type LiveBout, type QuickBout, type Royale, type Side, type Tx,
} from "@dohyo/sdk";
import { refuse } from "./social/errors.ts";
import { squadBots } from "./squad-bots.ts";
import { ensureFunded, type Keys } from "./keys.ts";
import type { BotPick } from "./live.ts";

const XLM = 10_000_000n;
/** The most a house bot puts on one fight. */
export const HOUSE_MAX_STAKE = 50n * XLM;
const HOUSE_MAX_BET = 10n * XLM;
const ROOM_FLOAT = 200n * XLM;
/** Seconds a join needs to land before its fight closes. The bots keep the four minutes everybody keeps. */
const JOIN_MARGIN = 8;
/** How many fights one visitor can keep from the house at once, and for how long. */
export const MOST_HELD = 10;
const HELD_FOR = 3_600_000;
/** Exhibitions stop when no browser has asked for the arena for this long. */
const IDLE_MS = 10 * 60_000;
/** Around the clock, the bots fight each other only while each of the two can spend this much. */
export const HOUSE_FLOOR = 300n * XLM;
/** Below this a bot asks Friendbot. */
const HOUSE_LOW = 500;
const DAY_MS = 24 * 3_600_000;
/** The most the network may charge to open an exhibition. It is usually about 0.4 XLM. */
const SHOW_MAX_FEE = XLM;
/** Coins that trade often enough to make five minutes worth watching. */
const HOUSE_MARKETS = FIGHT_MARKETS.filter((m) => ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "LINK"].includes(m.symbol));

export interface HouseLog {
  at: string;
  bot: string;
  action: string;
  hash?: string;
  /** Seconds between the fight's opening and the bot's join landing. */
  seconds?: number;
}

/** What the bots are called, and whose key each one has. The first season knows them as Talos, Milon and Atalanta. */
export const BOTS = [["Iwao", "TALOS"], ["Kashi", "MILON"], ["Sugi", "ATALANTA"]] as const;

/** The corner a bot takes: the one on offer, or a random one that isn't the opponent's. */
export function pickSide(c: Pick<Clash, "a" | "b" | "b_open">, rand: (n: number) => number = randomInt, moves: (symbol: string) => boolean = () => true): Side {
  if (!c.b_open) return c.b;
  const lively = HOUSE_MARKETS.filter((m) => moves(m.symbol));
  // On a day when none of them moves, a player who waits still gets a fight.
  const from = lively.length ? lively : HOUSE_MARKETS;
  for (;;) {
    const m = from[rand(from.length)];
    const side = { market: { feed: m.feed, symbol: m.symbol }, up: rand(2) === 1 };
    if (side.market.symbol !== c.a.market.symbol || side.up !== c.a.up) return side;
  }
}

/** Whether a bot should take this clash now. */
export function wants(c: Clash, bots: Set<string>, now: number, held: boolean): boolean {
  if (statusOf(c.status) !== "Open" || bots.has(c.creator) || c.stake > HOUSE_MAX_STAKE) return false;
  const left = closesAt(c.start_ts) - now;
  if (left < JOIN_MARGIN) return false;
  if (c.invited) return bots.has(c.invited);
  return !held || left <= HOLD_UNTIL;
}

/** Whether a bot should take this quick bout now. */
export const wantsQuick = (q: Pick<QuickBout, "a" | "status" | "stake">, bots: Set<string>, held: boolean) =>
  statusOf(q.status) === "Open" && !bots.has(q.a) && q.stake <= HOUSE_MAX_STAKE && !held;
/** Whether a bot should take this Live bout now. */
export const wantsLive = (b: Pick<LiveBout, "a" | "status" | "stake">, bots: Set<string>, held: boolean) =>
  statusOf(b.status) === "Open" && !bots.has(b.a) && b.stake <= HOUSE_MAX_STAKE && !held;
/** The coin that rose most in the last minute, but never the rival's. Null while there are no live prices. */
export function rivalCoin(theirs: string, minute: { coin: string; move: bigint }[]): { coin: string; move: bigint } | null {
  return minute.filter((m) => m.coin !== theirs).reduce<{ coin: string; move: bigint } | null>((best, m) => (!best || m.move > best.move ? m : best), null);
}
/** Any coin but the opener's. The number draws rise or fall as well, so none is better than another. */
export function quickCoin(theirs: string, rand: (n: number) => number = randomInt): string {
  const free = QUICK_COINS.filter((c) => c !== theirs);
  return free[rand(free.length)];
}

/** The setting's day, as the first moment after it (UTC). Undefined without the setting. */
export function alwaysUntil(day: string | undefined): number | undefined {
  if (!day) return undefined;
  const at = Date.parse(`${day}T00:00:00Z`);
  // February 30 would quietly become March 2.
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) throw new Error(`DOHYO_HOUSE_ALWAYS_UNTIL has to be a day like 2027-01-31, not "${day}".`);
  return at + DAY_MS;
}

/** A person's fight comes first from this many seconds before its bell, open or matched. It can be booked almost a day ahead. */
const SOON = 600;

/**
 * Why the bots don't fight each other right now. Undefined when they do. Until the setting's day they go on with nobody
 * here, but only between people's fights and while both can afford it. Without it, or after it, they need somebody here.
 */
export function restsBecause(o: {
  now: number;
  /** Until when the setting holds, in milliseconds. */
  until: number | undefined;
  /** Somebody looked in the last ten minutes. */
  here: boolean;
  /** The newest fights. */
  fights: Pick<Clash, "id" | "creator" | "joiner" | "status" | "start_ts" | "rounds">[];
  isBot: (address: string) => boolean;
  /** What the two can spend. Null: not read yet. */
  purses: { name: string; has: bigint | null }[];
}): string | undefined {
  if (!o.until || o.now * 1000 >= o.until) return o.here ? undefined : "nobody is here";
  const theirs = o.fights.find((c) => {
    if (o.isBot(c.creator) && (!c.joiner || o.isBot(c.joiner))) return false;
    const [st, bell] = [statusOf(c.status), Number(c.start_ts)];
    if (o.now < bell - SOON) return false;
    return (st === "Open" && o.now < closesAt(bell)) || (st === "Matched" && o.now < bell + 300 * Number(c.rounds));
  });
  if (theirs) return `fight #${theirs.id} comes first`;
  for (const p of o.purses) {
    if (p.has === null) return `${p.name}'s balance hasn't been read yet`;
    if (p.has < HOUSE_FLOOR) return `${p.name} can spend ${stroopsToXlm(p.has)} XLM, and stops below ${stroopsToXlm(HOUSE_FLOOR, 0)}`;
  }
  return undefined;
}

/** Whether a bot that is low may ask Friendbot: whenever somebody is here, and otherwise once a day at most. */
export const mayAsk = (here: boolean, lastAsked: number | undefined, now: number) => here || lastAsked === undefined || now - lastAsked >= DAY_MS;

class Bot {
  readonly agon: Agon;
  readonly address: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly name: string, readonly kp: Keypair) {
    this.address = kp.publicKey();
    this.agon = new Agon(this.address);
  }
  /** One transaction at a time per account, so sequence numbers never collide. */
  send<T>(h: Handle, build: () => Promise<Tx>): Promise<{ hash: string; result: T }> {
    const run = this.queue.then(async () => sendWithKeypair<T>(h, await build(), this.kp));
    this.queue = run.catch(() => undefined);
    return run;
  }
}

export class House {
  readonly bots: Bot[];
  readonly log: HouseLog[] = [];
  ready = false;
  error?: string;
  /** Whether a fight on these coins at this length is offered (still.ts), rather than one that would only tie. */
  moves: (a: string, b: string | null, rounds: number) => boolean = () => true;
  private addresses: Set<string>;
  private held = new Map<string, { at: number; visitor: string }>();
  /** Accounts that play through this server. */
  private known = new Set<string>();
  /** Work already started, by key, so a slow transaction is never sent twice. */
  private doing = new Set<string>();
  private lastSeen = Date.now();
  private balances = new Map<string, string>();
  private busy = false;
  /** What each bot can spend, and when it last asked Friendbot with nobody here. */
  private purse = new Map<string, bigint>();
  private asked = new Map<string, number>();
  /** Why the bots don't fight each other right now, for /health. */
  private rests: string | undefined;
  /** The next bell an exhibition may be priced for, and whether the last one was too dear. */
  private priced = 0;
  private tooDear = false;

  /** Until when the bots fight each other with nobody here, in milliseconds. */
  constructor(keys: Pick<Keys, (typeof BOTS)[number][1]>, private readonly until?: number) {
    this.bots = BOTS.map(([name, role]) => new Bot(name, keys[role]));
    this.addresses = new Set(this.bots.map((b) => b.address));
  }

  private get iwao() {
    return this.bots[0];
  }
  private get kashi() {
    return this.bots[1];
  }
  has(address: string) {
    return this.addresses.has(address);
  }

  /** Somebody has asked for the arena in the last ten minutes. */
  private here(now = Date.now()) {
    return now - this.lastSeen <= IDLE_MS;
  }

  /** For /health: whether the bots go on with nobody here, until when, and what stops them now. */
  get always() {
    if (!this.until) return null;
    return { until: new Date(this.until).toISOString(), on: Date.now() < this.until, rests: this.rests ?? null };
  }

  status() {
    this.lastSeen = Date.now();
    return {
      ready: this.ready,
      error: this.error,
      maxStake: HOUSE_MAX_STAKE,
      bots: this.bots.map((b) => ({ name: b.name, address: b.address, balance: this.balances.get(b.address) ?? null })),
      log: this.log.slice(0, 40),
    };
  }

  /**
   * Keeps a fight for a friend until shortly before it closes. Nobody has to sign for it, so one visitor can keep only
   * MOST_HELD of them, each for an hour from the first time it was asked. False if that is used up.
   */
  hold(kind: "clash" | "royale" | "quick" | "live", id: string, visitor: string, now = Date.now()): boolean {
    for (const [k, h] of this.held) if (now - h.at >= HELD_FOR) this.held.delete(k);
    const key = `${kind}:${id}`;
    if (this.held.has(key)) return true;
    if ([...this.held.values()].filter((h) => h.visitor === visitor).length >= MOST_HELD) return false;
    this.held.set(key, { at: now, visitor });
    return true;
  }

  /** An account that plays through this server, so its open fights are the house's to take at once. */
  meet(address: string) {
    this.known.add(address);
  }
  /** Whether a fight is left for a friend until just before it closes. */
  waits(kind: "clash" | "royale" | "quick" | "live", id: bigint | string, creator: string) {
    const h = this.held.get(`${kind}:${id}`);
    return (!!h && Date.now() - h.at < HELD_FOR) || !this.known.has(creator);
  }

  /** Funds, labels and starts the bots. */
  async start(intervalMs = 3_000) {
    await Promise.all(this.bots.map(async (b) => {
      await ensureFunded(b.kp);
      // Every Season contract has to know its bots before it scores a fight of theirs.
      const [name] = await b.agon.each()[0].season.houseNames([b.address]);
      if (!name) {
        const { hash } = await b.send(b.agon.season.h, () => b.agon.season.declareHouse(b.address, b.name));
        this.note(b, "registered as a house bot", hash);
      }
      if ((await b.agon.rooms.balance(b.address)) < HOUSE_MAX_BET) {
        const { hash } = await b.send(b.agon.rooms.h, () => b.agon.rooms.deposit(b.address, ROOM_FLOAT));
        this.note(b, `put ${stroopsToXlm(ROOM_FLOAT, 0)} XLM in its room wallet`, hash);
      }
    }));
    this.ready = true;
    const tick = async () => {
      if (this.busy) return;
      this.busy = true;
      try {
        await Promise.all([this.clashes(), this.rooms(), this.royales()]);
        this.error = undefined;
      } catch (e) {
        this.error = (e as Error).message.slice(0, 200);
        console.error("[house] tick failed:", this.error);
      } finally {
        this.busy = false;
      }
    };
    void tick();
    void this.refill();
    const timers = [setInterval(tick, intervalMs), setInterval(() => void this.refill(), 5 * 60_000)];
    return () => timers.forEach(clearInterval);
  }

  private note(b: Bot, action: string, hash?: string, seconds?: number) {
    this.log.unshift({ at: new Date().toISOString(), bot: b.name, action, hash, seconds });
    this.log.length = Math.min(this.log.length, 200);
    console.log(`[house] ${b.name} ${action}${hash ? " " + hash : ""}${seconds !== undefined ? ` (${seconds} s after it opened)` : ""}`);
  }

  private async refill() {
    for (const b of this.bots) {
      try {
        await this.fill(b);
        if ((await b.agon.rooms.balance(b.address)) < HOUSE_MAX_BET) await b.send(b.agon.rooms.h, () => b.agon.rooms.deposit(b.address, ROOM_FLOAT));
        this.balances.set(b.address, (await xlmBalance(b.address)).toString());
      } catch (e) {
        console.error(`[house] ${b.name} refill failed: ${(e as Error).message.slice(0, 160)}`);
      }
    }
  }

  /** Tops a bot up when it is low. Fights that nobody watches mustn't lean on Friendbot. */
  private async fill(b: Bot) {
    const has = await spendable(server, b.address).catch(() => null);
    if (has !== null) this.purse.set(b.address, has);
    if (has !== null && has >= BigInt(HOUSE_LOW) * XLM) return;
    if (!mayAsk(this.here(), this.asked.get(b.address), Date.now())) return;
    this.asked.set(b.address, Date.now());
    await ensureFunded(b.kp, HOUSE_LOW);
    this.purse.set(b.address, await spendable(server, b.address));
  }

  /** Runs one piece of work at most once at a time; a failure is logged and may be retried next tick. */
  private once(key: string, b: Bot, action: string, fn: () => Promise<{ hash: string; seconds?: number }>) {
    if (this.doing.has(key)) return;
    this.doing.add(key);
    fn().then(
      (r) => this.note(b, action, r.hash, r.seconds),
      (e) => {
        this.note(b, `couldn't: ${action} (${(e as Error).message.slice(0, 140)})`);
        setTimeout(() => this.doing.delete(key), 5_000);
      },
    );
  }

  private now() {
    return Math.floor(Date.now() / 1000);
  }

  private async clashes() {
    const list = await this.iwao.agon.clash.list(0n, 20);
    const now = this.now();
    for (const c of list) {
      if (!wants(c, this.addresses, now, this.waits("clash", c.id, c.creator))) continue;
      const b = this.bots.find((x) => x.address === c.invited) ?? this.iwao;
      const side = pickSide(c, undefined, (s) => this.moves(c.a.market.symbol, s, Number(c.rounds)));
      this.once(`clash:${c.id}`, b, `took clash #${c.id} with ${side.market.symbol} ${side.up ? "up" : "down"}`, async () => {
        const { hash } = await b.send(b.agon.clash.h, () => b.agon.clash.join(c.id, b.address, side));
        return { hash, seconds: this.now() - Number(c.created_at) };
      });
    }
    await this.exhibition(list, now);
  }

  /** Answers a quick bout. `joined` is called once the bot's stake is in. */
  quick(q: QuickBout, joined: () => void) {
    const name = `${q.a}:${q.n}`;
    if (!this.ready || !wantsQuick(q, this.addresses, this.waits("quick", name, q.a))) return;
    const b = this.bots[randomInt(this.bots.length)];
    const coin = quickCoin(q.a_coin);
    this.once(`quick:${name}`, b, `took ${q.a.slice(0, 4)}…${q.a.slice(-4)}'s quick bout ${q.n} with ${coin}`, async () => {
      const { hash } = await b.send(b.agon.quick.h, () => b.agon.quick.join(q.a, q.n, b.address, coin));
      joined();
      return { hash, seconds: this.now() - Number(q.opened_at) };
    });
  }

  /** Answers a Live bout. The three take turns, by the opener's own count. `picks` is told the coin at once, `joined` once the bot's stake is in. */
  live(q: LiveBout, minute: { coin: string; move: bigint }[], picks: (why: BotPick) => void, joined: () => void) {
    const name = `${q.a}:${q.n}`;
    if (!this.ready || !wantsLive(q, this.addresses, this.waits("live", name, q.a))) return;
    const pick = rivalCoin(q.a_coin, minute);
    // Without prices nobody could win, and both stakes would lie there for an hour.
    if (!pick) return;
    const b = this.bots[(q.n - 1) % this.bots.length];
    this.once(`live:${name}`, b, `took ${q.a.slice(0, 4)}…${q.a.slice(-4)}'s Live bout ${q.n} with ${pick.coin}`, async () => {
      picks({ bot: b.name, coin: pick.coin, move: String(pick.move) });
      const { hash } = await b.send(b.agon.live.h, () => b.agon.live.join(q.a, q.n, b.address, pick.coin));
      joined();
      return { hash, seconds: this.now() - Number(q.opened_at) };
    });
  }

  /** An exhibition for the next bell, if no fight is booked for it and someone is watching, or the setting keeps them going. */
  private async exhibition(list: Clash[], now: number) {
    const purses = [this.kashi, this.iwao].map((b) => ({ name: b.name, has: this.purse.get(b.address) ?? null }));
    this.rests = restsBecause({ now, until: this.until, here: this.here(), fights: list, isBot: (a) => this.has(a), purses });
    if (this.rests) return;
    // Two transactions have to land before it closes, and a player's own fight comes first if there is one.
    const bell = nextBoundary(JOIN_LEAD + 20, now);
    if (bell - now > 298) return;
    if (list.some((c) => Number(c.start_ts) === bell && statusOf(c.status) === "Matched")) return;
    const a = pickSide({ a: { market: { feed: 0, symbol: "" }, up: true }, b: { market: { feed: 0, symbol: "" }, up: true }, b_open: true }, undefined, (s) => this.moves(s, null, 1));
    const b = pickSide({ a, b: a, b_open: true }, undefined, (s) => this.moves(a.market.symbol, s, 1));
    if (!this.moves(a.market.symbol, b.market.symbol, 1)) return;
    const { kashi, iwao } = this;
    const open = () => kashi.agon.clash.open({ creator: kashi.address, a, b, stake: XLM, startTs: bell, rounds: 1, invited: iwao.address });
    if (!(await this.affordable(bell, open))) return;
    this.once(`show:${bell}`, kashi, "called out Iwao for an exhibition at the next bell", async () => {
      const { hash, result: id } = await kashi.send<bigint>(kashi.agon.clash.h, open);
      this.once(`clash:${id}`, iwao, `took exhibition clash #${id}`, () => iwao.send(iwao.agon.clash.h, () => iwao.agon.clash.join(id, iwao.address, b)));
      return { hash };
    });
  }

  /** Prices one exhibition per bell by simulation, and says so when they stop or start again. */
  private async affordable(bell: number, open: () => Promise<Tx>): Promise<boolean> {
    if (this.priced === bell) return !this.tooDear;
    const fee = networkFee(await open());
    this.priced = bell;
    const was = this.tooDear;
    this.tooDear = fee > SHOW_MAX_FEE;
    if (this.tooDear !== was) this.note(this.kashi, this.tooDear ? `paused exhibitions: opening one costs ${stroopsToXlm(fee)} XLM in network fees` : "started exhibitions again: network fees are back to normal");
    return !this.tooDear;
  }

  /** Balances a room round a player has bet on, so there is always someone to win from. */
  private async rooms() {
    const now = this.now();
    const b = this.iwao;
    for (const r of await b.agon.rooms.rooms()) {
      const period = Number(r.period);
      const lock = openRound(period, now, JOIN_LEAD + JOIN_MARGIN);
      const key = `room:${r.id}:${lock}`;
      if (this.doing.has(key)) continue;
      const round = await b.agon.rooms.round(r.id, lock);
      const players = round.bettors.filter((x) => !this.has(x));
      if (!players.length || round.bettors.some((x) => this.has(x))) continue;
      const up = BigInt(round.up_pool);
      const down = BigInt(round.down_pool);
      if (up > 0n && down > 0n) continue;
      const pool = up + down;
      const amount = pool > HOUSE_MAX_BET ? HOUSE_MAX_BET : pool;
      const side = up === 0n;
      this.once(key, b, `bet ${stroopsToXlm(amount)} XLM ${side ? "up" : "down"} in ${r.name}`, () =>
        b.send(b.agon.rooms.h, () => b.agon.rooms.bet(b.address, r.id, lock, side, amount)),
      );
    }
  }

  /** Fills the empty seats of a royale a player has entered. */
  private async royales() {
    const now = this.now();
    for (const r of await this.iwao.agon.royale.list(0n, 10)) {
      const left = closesAt(r.start_ts) - now;
      if (statusOf(r.status) !== "Open" || left < JOIN_MARGIN || r.stake > HOUSE_MAX_STAKE) continue;
      if (!r.entries.some((e) => !this.has(e.player))) continue;
      if (left > HOLD_UNTIL && this.waits("royale", r.id, r.creator)) continue;
      const free = this.bots.filter((b) => !r.entries.some((e) => e.player === b.address));
      for (const b of free.slice(0, r.max_players - r.entries.length)) this.enter(b, r);
    }
  }

  private enter(b: Bot, r: Royale) {
    this.once(`royale:${r.id}:${b.name}`, b, `entered royale #${r.id}`, () =>
      b.send(b.agon.royale.h, () => b.agon.royale.join(r.id, b.address)),
    );
  }

  /** Reserve the squad before the first read and through confirmation, even for requests with different passes. */
  async fillSquad(id: bigint, passes: Record<string, string>) {
    const key = `squad:${id}`;
    if (this.doing.has(key)) refuse("NOT_ALLOWED", "A bot is already joining this squad.");
    this.doing.add(key);
    try {
      const { squads, season } = this.iwao.agon;
      const squad = await squads.get(id);
      if (squad.vault) refuse("NOT_ALLOWED", "This squad already has its three members.");
      if ((await squadBots(squad.members, season, (a) => this.has(a))).length) refuse("NOT_ALLOWED", "This squad already has a house bot. Invite a friend.");

      // Always the same key for this id, even across retries or server processes. The contract rejects duplicate keys.
      const b = squadBot(id, this.bots);
      const ticket = passes[b.address];
      if (typeof ticket !== "string" || !/^[0-9a-f]{128}$/i.test(ticket)) refuse("BAD_INPUT", "This bot needs a valid invite. Reload the squad and try again.");
      const { hash } = await b.send(b.agon.squads.h, () =>
        b.agon.squads.join({ id, who: b.address, name: `${b.name} (house bot)`, key: b.kp.rawPublicKey(), pass: Buffer.from(ticket, "hex") }),
      );
      this.note(b, `took a seat in squad #${id}`, hash);
      return [hash];
    } finally {
      this.doing.delete(key);
    }
  }

  /** The bot holding a seat in this vault, if any; it co-signs after a human member. */
  signerIn(members: string[]): { address: string; kp: Keypair } | undefined {
    const b = this.bots.find((x) => members.includes(x.address));
    return b && { address: b.address, kp: b.kp };
  }
}

