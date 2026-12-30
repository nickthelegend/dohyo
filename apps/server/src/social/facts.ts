/**
 * What the chain says about squads, fights, rounds and rooms, kept close so that a chat line never waits for testnet.
 *
 * `Facts` holds the last answers, in memory and in the database. `Feed` is the only thing that writes to it: it reads
 * everything once, then follows the contracts' events and reads again whatever an event names. Nothing here comes from
 * a message's sender.
 */
import { StrKey, rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import {
  Agon, FIRST_DEPLOY_LEDGER, RESOLUTION, STROOPS, TESTNET, cursorLedger, eventFilters, gameAt, patient, secondKeySeat, server as testnet, statusOf, stroopsToXlm,
  type Clash, type ClashStatus, type Room, type Royale, type RoyaleStatus, type RoundStatus, type SquadFacts, type SquadOnChain,
} from "@dohyo/sdk";
import type { Db } from "./db.ts";
import { Refused } from "./errors.ts";

export interface SquadFact {
  secondKey?: string;
  id: string;
  name: string;
  founder: string;
  members: { address: string; name: string }[];
  vault: string | null;
  createdAt: number;
}
export interface SideFact {
  symbol: string;
  up: boolean;
  start: string;
  end: string;
  score: string;
}
export interface ClashFact {
  id: string;
  creator: string;
  joiner: string | null;
  invited: string | null;
  a: SideFact;
  b: SideFact;
  bOpen: boolean;
  stake: string;
  startTs: number;
  rounds: number;
  status: ClashStatus;
  winner: string | null;
  stale: boolean;
  settledAt: number;
}
export interface RoyaleFact {
  id: string;
  creator: string;
  stake: string;
  startTs: number;
  players: string[];
  maxPlayers: number;
  status: RoyaleStatus;
  winner: string | null;
}
export interface RoomFact {
  id: number;
  name: string;
  symbol: string;
  period: number;
}
export interface ScoredFact {
  season: number;
  /** False when it gave nobody points: void, a small stake, only bots, or the same two too often that week. */
  counted: boolean;
}
export interface BetFact {
  room: number;
  lockTs: number;
  player: string;
  up: boolean;
  amount: string;
  payout: string;
  status: RoundStatus;
  won: boolean | null;
}

/** Something that changed on chain. `hash` is the transaction, when an event told of it. */
export type Change =
  | { kind: "clash"; before: ClashFact | null; now: ClashFact; hash?: string }
  | { kind: "squad"; before: SquadFact | null; now: SquadFact; hash?: string }
  | { kind: "royale"; before: RoyaleFact | null; now: RoyaleFact; hash?: string }
  | { kind: "round"; room: number; lockTs: number; hash?: string }
  | { kind: "record"; squad: string }
  | { kind: "scored"; clash: string }
  | ({ kind: "moved"; squad: string; hash: string } & Moves);

/** XLM one transaction moved in and out of an account. */
export interface Moves {
  moves: { out: boolean; /** who got it, or gave it */ other: string; amount: string }[];
  /** The fight it was about, if the same transaction names one. */
  clash?: string;
}

const FINAL = new Set(["Settled", "Refunded", "Cancelled", "Finished", "Void"]);
export const isOver = (status: string) => FINAL.has(status);

export const EMPTY_RECORD: SquadFacts = { balance: "0", fights: 0, wins: 0, losses: 0, draws: 0, warsWon: 0 };

export class Facts {
  readonly squads = new Map<string, SquadFact>();
  readonly clashes = new Map<string, ClashFact>();
  /** Those that aren't over. */
  readonly running = new Map<string, ClashFact>();
  readonly royales = new Map<string, RoyaleFact>();
  readonly rooms = new Map<number, RoomFact>();
  private readonly bets = new Map<string, BetFact>();
  /** What the Season contract made of a finished clash. */
  readonly scored = new Map<string, ScoredFact>();
  private readonly records = new Map<string, Omit<SquadFacts, "warsWon">>();
  /** squads by member, and by vault */
  private readonly of = new Map<string, Set<string>>();
  private readonly vaults = new Map<string, string>();
  private readonly listeners: ((c: Change) => void)[] = [];
  /** When testnet last answered. */
  checkedAt = 0;

  constructor(private readonly db: Db) {
    for (const r of db.all<{ kind: string; id: string; value: string }>("SELECT kind, id, value FROM facts")) {
      const v = JSON.parse(r.value);
      if (r.kind === "clash") this.clash(v);
      else if (r.kind === "squad") this.index(v);
      else if (r.kind === "royale") this.royales.set(r.id, v);
      else if (r.kind === "room") this.rooms.set(Number(r.id), v);
      else if (r.kind === "record") this.records.set(r.id, v);
      else if (r.kind === "bet") this.bets.set(r.id, v);
      else if (r.kind === "scored") this.scored.set(r.id, v);
    }
  }

  onChange(fn: (c: Change) => void) {
    this.listeners.push(fn);
  }
  private tell(c: Change) {
    for (const fn of this.listeners) fn(c);
  }
  private keep(kind: string, id: string, value: unknown, final: boolean) {
    this.db.run(
      "INSERT INTO facts (kind, id, value, final, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET value = excluded.value, final = excluded.final, at = excluded.at",
      kind, id, JSON.stringify(value), final ? 1 : 0, Date.now(),
    );
  }

  /* ---- squads ---- */

  private index(s: SquadFact) {
    for (const m of this.squads.get(s.id)?.members ?? []) this.of.get(m.address)?.delete(s.id);
    this.squads.set(s.id, s);
    for (const m of s.members) {
      const set = this.of.get(m.address) ?? new Set();
      this.of.set(m.address, set.add(s.id));
    }
    if (s.vault) this.vaults.set(s.vault, s.id);
  }
  putSquad(now: SquadFact, hash?: string) {
    const before = this.squads.get(now.id) ?? null;
    if (before && JSON.stringify(before) === JSON.stringify(now)) return;
    this.index(now);
    this.keep("squad", now.id, now, false);
    this.tell({ kind: "squad", before, now, hash });
  }
  /** The squads this address holds a key in. */
  keysOf(address: string): string[] {
    return [...(this.of.get(address) ?? [])];
  }
  squadOfVault(vault: string | null): SquadFact | undefined {
    return vault ? this.squads.get(this.vaults.get(vault) ?? "") : undefined;
  }
  putRecord(squad: string, r: Omit<SquadFacts, "warsWon">) {
    const before = this.records.get(squad);
    if (before && JSON.stringify(before) === JSON.stringify(r)) return;
    this.records.set(squad, r);
    this.keep("record", squad, r, false);
    this.tell({ kind: "record", squad });
  }
  record(squad: string): SquadFacts {
    const vault = this.squads.get(squad)?.vault;
    let warsWon = 0;
    if (vault) for (const c of this.clashes.values()) if (c.winner === vault && this.warOf(c)) warsWon++;
    return { ...EMPTY_RECORD, ...this.records.get(squad), warsWon };
  }

  /* ---- fights ---- */

  private clash(c: ClashFact) {
    this.clashes.set(c.id, c);
    if (isOver(c.status)) this.running.delete(c.id);
    else this.running.set(c.id, c);
  }
  putClash(now: ClashFact, hash?: string) {
    const before = this.clashes.get(now.id) ?? null;
    if (before && JSON.stringify(before) === JSON.stringify(now)) return;
    this.clash(now);
    this.keep("clash", now.id, now, isOver(now.status));
    this.tell({ kind: "clash", before, now, hash });
  }
  /** Both squads, if this clash is between two vaults. An open one counts when it is reserved for a vault. */
  warOf(c: ClashFact): { a: SquadFact; b: SquadFact } | null {
    const a = this.squadOfVault(c.creator);
    const b = this.squadOfVault(c.joiner ?? c.invited);
    return a && b ? { a, b } : null;
  }
  /** Matched clashes from the opening bell to the result. */
  live(now = Date.now() / 1000): ClashFact[] {
    return [...this.running.values()].filter((c) => c.status === "Matched" && now >= c.startTs);
  }
  fightOf(address: string): ClashFact | undefined {
    // Over is over, also while it waits for somebody to settle it.
    return this.live().find((c) => (c.creator === address || c.joiner === address) && Date.now() / 1000 < c.startTs + c.rounds * RESOLUTION);
  }

  putScored(clash: string, s: ScoredFact) {
    if (this.scored.has(clash)) return; // the contract scores a fight once
    this.scored.set(clash, s);
    this.keep("scored", clash, s, true);
    this.tell({ kind: "scored", clash });
  }

  putRoyale(now: RoyaleFact, hash?: string) {
    const before = this.royales.get(now.id) ?? null;
    if (before && JSON.stringify(before) === JSON.stringify(now)) return;
    this.royales.set(now.id, now);
    this.keep("royale", now.id, now, isOver(now.status));
    this.tell({ kind: "royale", before, now, hash });
  }
  putRoom(r: RoomFact) {
    this.rooms.set(r.id, r);
    this.keep("room", String(r.id), r, true);
  }
  putBet(b: BetFact) {
    const id = betId(b.room, b.lockTs, b.player);
    this.bets.set(id, b);
    this.keep("bet", id, b, b.status !== "Open");
  }
  bet(room: number, lockTs: number, player: string) {
    return this.bets.get(betId(room, lockTs, player));
  }
  /** Bets of one round that somebody has shown in a chat or a call. */
  betsIn(room: number, lockTs: number): BetFact[] {
    return [...this.bets.values()].filter((b) => b.room === room && b.lockTs === lockTs);
  }
  openBets(): BetFact[] {
    return [...this.bets.values()].filter((b) => b.status === "Open");
  }
  roundsOver(room: number, lockTs: number, hash?: string) {
    this.tell({ kind: "round", room, lockTs, hash });
  }
  vaultMoved(squad: string, hash: string, m: Moves) {
    this.tell({ kind: "moved", squad, hash, ...m });
  }
}
const betId = (room: number, lockTs: number, player: string) => `${room}/${lockTs}/${player}`;

/* ------------------------------------------------ contract answers as plain JSON */

const side = (s: Clash["a"], start: bigint, end: bigint, score: bigint): SideFact => ({ symbol: s.market.symbol, up: s.up, start: String(start), end: String(end), score: String(score) });
export const clashFact = (c: Clash): ClashFact => ({
  id: String(c.id), creator: c.creator, joiner: c.joiner ?? null, invited: c.invited ?? null, a: side(c.a, c.a_start, c.a_end, c.a_score), b: side(c.b, c.b_start, c.b_end, c.b_score),
  bOpen: c.b_open, stake: String(c.stake), startTs: Number(c.start_ts), rounds: c.rounds, status: statusOf(c.status) as ClashStatus, winner: c.winner ?? null, stale: c.stale, settledAt: Number(c.settled_at),
});
export const squadFact = (s: SquadOnChain): SquadFact => ({
  id: String(s.id), name: s.name, founder: s.founder, secondKey: secondKeySeat(s)?.address, members: s.members.map((m) => ({ address: m.address, name: m.name })), vault: s.vault ?? null, createdAt: Number(s.created_at) * 1000,
});
export const royaleFact = (r: Royale): RoyaleFact => ({
  id: String(r.id), creator: r.creator, stake: String(r.stake), startTs: Number(r.start_ts), players: r.entries.map((e) => e.player), maxPlayers: r.max_players, status: statusOf(r.status) as RoyaleStatus, winner: r.winner ?? null,
});
/** Read from the XLM contract's own `transfer` events, which are written only when the money really moved. */
export function movesOf(events: xdr.ContractEvent[], account: string): Moves {
  const out: Moves = { moves: [] };
  for (const e of events) {
    if (!e.contractId) continue;
    const contract = StrKey.encodeContract(e.contractId.value);
    const [what, a, b] = e.body.v0.topics.map(native);
    if (what === "clash" && gameAt(contract)?.game === "clash") out.clash = String(b);
    if (contract !== TESTNET.xlm || what !== "transfer" || (a !== account && b !== account)) continue;
    const data = native(e.body.v0.data) as bigint | { amount: bigint };
    out.moves.push({ out: a === account, other: String(a === account ? b : a), amount: String(typeof data === "bigint" ? data : data.amount) });
  }
  return out;
}
const roomFact = (r: Room): RoomFact => ({ id: r.id, name: r.name, symbol: r.market.symbol, period: Number(r.period) });

/* ------------------------------------------------ the reader */

const EVERY = 6_000;
/** Balances move without an event of ours: somebody can send a vault XLM. */
const RECORDS_EVERY = 60_000;
/** The keeper scores a fight up to a minute after its end. */
const SCORES_EVERY = 15_000;

const native = (v: xdr.ScVal): unknown => {
  try {
    return scValToNative(v);
  } catch {
    return undefined;
  }
};

const PAGE = 25;
/**
 * A contract's whole list, newest first, or down to the first page with nothing new on it. Its numbers have no gaps, so
 * after the first page the next ones are known and four are asked for at once.
 */
export async function pages<T extends { id: number | bigint }>(page: (before: bigint) => Promise<T[]>, known: (t: T) => boolean = () => false): Promise<T[]> {
  const out = await page(0n);
  const done = (p: T[]) => p.length < PAGE || p.every(known);
  if (done(out)) return out;
  for (let before = BigInt(out.at(-1)!.id); before > 1n; before -= BigInt(4 * PAGE)) {
    const got = await Promise.all([0, 1, 2, 3].map((i) => before - BigInt(i * PAGE)).filter((b) => b > 1n).map(page));
    out.push(...got.flat());
    if (got.some(done)) break;
  }
  return out;
}

/** How long to wait for a transaction that testnet doesn't know yet. */
const PATIENCE = 10 * 60_000;

/** What became of a transaction. */
export type Fate = "landed" | "failed" | "unknown";

/** A squad's vote that the relay has sent. */
export interface Sent {
  squad: string;
  hash: string;
  /** When it was proposed, in milliseconds. */
  at: number;
}

export class Feed {
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private recordsAt = 0;
  private scoresAt = 0;
  private down = false;

  constructor(
    private readonly db: Db,
    private readonly facts: Facts,
    private readonly sent: () => Sent[] = () => [],
    private readonly agon = new Agon(),
    private readonly chain: rpc.Server = testnet,
  ) {}

  start() {
    let ready = false;
    const from = Date.now();
    if (!this.db.meta("moves_since")) this.db.setMeta("moves_since", String(Date.now()));
    const step = async () => {
      try {
        // The events first: they bring the transaction of what happened while this server was off. Then everything they
        // might not have told, and on the very first start that is all of it.
        await this.follow();
        if (!ready) {
          await this.readAll();
          if (!this.ready) console.log(`[social] read testnet for the first time in ${((Date.now() - from) / 1000).toFixed(1)} s`);
          this.db.setMeta("feed_ready", "1");
          ready = true;
        }
        await this.sentVotes();
        if (Date.now() - this.recordsAt > RECORDS_EVERY) await this.records();
        if (Date.now() - this.scoresAt > SCORES_EVERY) await this.scores();
        this.facts.checkedAt = Date.now();
        if (this.down) console.log("[social] testnet answers again");
        this.down = false;
      } catch (e) {
        if (!this.down) console.error("[social] can't read testnet, so cards may be old:", (e as Error).message?.slice(0, 200));
        this.down = true;
      }
      if (!this.stopped) this.timer = setTimeout(step, this.down ? 4 * EVERY : EVERY);
    };
    void step();
  }
  /** False until testnet has been read once. Before that, an empty list or a zero would be a guess. */
  get ready(): boolean {
    return (this.wasReady ||= !!this.db.meta("feed_ready"));
  }
  private wasReady = false;
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /**
   * Everything once: squads, rooms and every clash and royale that wasn't over when last seen. On a server's first start
   * the chat waits for this, so all of it is asked for side by side. It is put down in order: a fight between two vaults
   * is a war only once their squads are known.
   */
  async readAll() {
    const [squads, rooms, royales, ...fights] = await Promise.all([
      pages((before) => this.agon.squads.list(before, PAGE)),
      pages((before) => this.agon.rooms.rooms(Number(before), PAGE)),
      this.agon.royale.list(0n, 20),
      // Every contract on its own: a page of fights that are all known and over ends the search there.
      ...this.agon.each().map(({ clash }) => pages((before) => clash.list(before, PAGE), (c) => isOver(this.facts.clashes.get(String(c.id))?.status ?? ""))),
    ]);
    for (const s of squads) this.facts.putSquad(squadFact(s));
    for (const r of rooms) this.facts.putRoom(roomFact(r));
    for (const c of fights.flat()) this.facts.putClash(clashFact(c));
    for (const c of [...this.facts.running.values()]) await this.clash(c.id);
    for (const b of this.facts.openBets()) await this.bet(b.room, b.lockTs, b.player);
    for (const r of royales) this.facts.putRoyale(royaleFact(r));
    await this.records();
  }

  private async records() {
    await this.record(...this.facts.squads.keys());
    this.recordsAt = Date.now();
  }
  async record(...squads: string[]) {
    const vaults = squads.flatMap((id) => ((v) => (v ? [[id, v] as const] : []))(this.facts.squads.get(id)?.vault));
    const found = await this.agon.squads.records(vaults.map(([, v]) => v));
    for (const [id, v] of vaults) {
      const { balance, stats: s } = found.get(v)!;
      this.facts.putRecord(id, { balance: String(balance), fights: s.fights, wins: s.wins, losses: s.losses, draws: s.draws });
    }
  }

  /**
   * What left and reached the vaults: from the transactions of their fights, which the contracts' events name, and of
   * the votes this server sent. A vault moved from somewhere else shows only in its balance.
   */
  private readonly waiting = new Map<string, { squad: string; hash: string; since: number }>();
  private readonly looked = new Set<string>();
  private async vault(v: { squad: string; hash: string }) {
    const key = `${v.squad}/${v.hash}`;
    if (this.looked.has(key)) return;
    const since = this.waiting.get(key)?.since ?? Date.now();
    const vault = this.facts.squads.get(v.squad)?.vault;
    const tx = vault ? await patient(() => this.chain.getTransaction(v.hash)) : null;
    if (tx?.status === rpc.Api.GetTransactionStatus.NOT_FOUND && Date.now() - since < PATIENCE) return void this.waiting.set(key, { squad: v.squad, hash: v.hash, since });
    const m = tx?.status === rpc.Api.GetTransactionStatus.SUCCESS ? movesOf(tx.events.contractEventsXdr.flat(), vault!) : null;
    // The new balance first: it has to be there when the bot tells of it. If that read fails, all of this comes again.
    if (m?.moves.length) await this.record(v.squad);
    if (this.looked.size > 5_000) this.looked.clear(); // the bot says each thing once anyway
    this.looked.add(key);
    this.waiting.delete(key);
    if (m?.moves.length) this.facts.vaultMoved(v.squad, v.hash, m);
  }
  private async sentVotes() {
    // Older ones testnet has forgotten, and what came before this server first looked is history.
    const since = Math.max(Number(this.db.meta("moves_since")), Date.now() - 7 * 24 * 3_600_000);
    const all = new Map<string, { squad: string; hash: string }>([...this.waiting, ...this.sent().filter((v) => v.at > since).map((v) => [`${v.squad}/${v.hash}`, v] as const)]);
    for (const v of all.values()) await this.vault(v);
  }

  /** Asks for a transaction nobody could tell about at `since`. One that testnet still doesn't have when its minute to land is long over never will. */
  async fate(hash: string, since: number): Promise<Fate> {
    const tx = await patient(() => this.chain.getTransaction(hash));
    if (tx.status === rpc.Api.GetTransactionStatus.SUCCESS) return "landed";
    if (tx.status === rpc.Api.GetTransactionStatus.FAILED) return "failed";
    return tx.latestLedgerCloseTime * 1000 > since + 3 * 60_000 ? "failed" : "unknown";
  }

  /** Reads one clash. Null if the contract has no such number. */
  async clash(id: string, hash?: string): Promise<ClashFact | null> {
    const c = await asked(() => this.agon.clash.get(BigInt(id)));
    if (!c) return null;
    const f = clashFact(c);
    this.facts.putClash(f, hash);
    return f;
  }
  async squad(id: string, hash?: string): Promise<SquadFact | null> {
    const s = await asked(() => this.agon.squads.get(BigInt(id)));
    if (!s) return null;
    const f = squadFact(s);
    this.facts.putSquad(f, hash);
    return f;
  }
  async royale(id: string, hash?: string): Promise<RoyaleFact | null> {
    const r = await asked(() => this.agon.royale.get(BigInt(id)));
    if (!r) return null;
    const f = royaleFact(r);
    this.facts.putRoyale(f, hash);
    return f;
  }
  async room(id: number): Promise<RoomFact | null> {
    const r = await asked(() => this.agon.rooms.room(id));
    if (!r) return null;
    this.facts.putRoom(roomFact(r));
    return roomFact(r);
  }
  /** Somebody's fights, or null when testnet doesn't answer. */
  async stats(who: string): Promise<{ fights: number; wins: number; losses: number; draws: number } | null> {
    return this.remember(`stats/${who}`, 30_000, async () => {
      const s = await this.agon.clash.stats(who);
      return { fights: s.fights, wins: s.wins, losses: s.losses, draws: s.draws };
    });
  }
  /** Somebody's place this week, or null without points. Equal points share a place. */
  async rank(who: string): Promise<number | null> {
    const board = await this.board();
    const mine = board?.find((r) => r.player === who)?.points ?? 0;
    return mine > 0 ? 1 + board!.filter((r) => r.points > mine).length : null;
  }
  /** This season's week, in unix seconds. */
  week(): Promise<{ from: number; to: number } | null> {
    return this.remember("week", 60_000, async () => {
      const s = await this.agon.season.summary(await this.agon.season.season());
      return { from: Number(s.start_ts), to: Number(s.end_ts) };
    });
  }
  private board() {
    return this.remember("board", 60_000, async () => (await this.agon.season.board(await this.agon.season.season())).map((r) => ({ player: r.player, points: r.points })));
  }
  private readonly recent = new Map<string, { at: number; value: Promise<unknown> }>();
  /** The last answer while it is fresh. Null when testnet doesn't answer. */
  private remember<T>(id: string, ms: number, read: () => Promise<T>): Promise<T | null> {
    const had = this.recent.get(id);
    if (had && Date.now() - had.at < ms) return had.value as Promise<T | null>;
    if (this.recent.size > 2_000) this.recent.clear();
    const value = read().catch((e) => {
      console.error("[social] a read of testnet failed:", (e as Error).message?.slice(0, 200));
      this.recent.delete(id);
      return null;
    });
    this.recent.set(id, { at: Date.now(), value });
    return value;
  }

  /** One person's bet in one round, with how the round ended. */
  async bet(room: number, lockTs: number, player: string): Promise<BetFact | null> {
    const b = await asked(() => this.agon.rooms.betOf(room, lockTs, player));
    if (!b) return null;
    const round = await this.agon.rooms.round(room, lockTs);
    const status = statusOf(round.status) as RoundStatus;
    const f: BetFact = { room, lockTs, player, up: b.up, amount: String(b.amount), payout: String(b.payout), status, won: status === "Settled" ? BigInt(b.payout) > 0n : null };
    this.facts.putBet(f);
    return f;
  }

  /** Reads the events since last time, and then whatever they name. */
  follow() {
    return this.walk("feed_cursor", eventFilters(["clash", "rooms", "royale"], true), false, (events) => this.apply(events));
  }
  /** Which fights the Season contracts scored, from their own events: a week of them on the first start. */
  async scores() {
    await this.walk("season_cursor", eventFilters(["season"]), true, (events) => {
      for (const e of events) {
        const [kind, action, season] = e.topic.map(native);
        const v = native(e.value) as { royale?: boolean; id?: bigint; counted?: boolean } | undefined;
        if (kind === "season" && action === "record" && v && !v.royale) this.facts.putScored(String(v.id), { season: Number(season), counted: !!v.counted });
      }
    });
    if (!this.scored) this.db.setMeta("season_read", "1");
    this.scoresAt = Date.now();
  }
  /** False until those have been read once. */
  get scored(): boolean {
    return (this.wasScored ||= !!this.db.meta("season_read"));
  }
  private wasScored = false;

  /** Follows the events of some contracts from where `key` says it was. The first time from now on, or with `all` from the oldest there are. */
  private async walk(key: string, filters: rpc.Api.EventFilter[], all: boolean, each: (events: rpc.Api.EventResponse[]) => Promise<void> | void) {
    const latest = (await patient(() => this.chain.getLatestLedger())).sequence;
    let cursor = this.db.meta(key);
    const first = async () => {
      if (!all && !this.db.meta(key)) return this.chain.getEvents({ startLedger: latest, filters, limit: 200 });
      const { oldestLedger } = await patient(() => this.chain.getHealth());
      return this.chain.getEvents({ startLedger: Math.min(Math.max(FIRST_DEPLOY_LEDGER, oldestLedger + 1), latest), filters, limit: 200 });
    };
    // Down for longer than the RPC keeps events (about a week): start from the oldest it has. The state was read anyway.
    let page = await patient(() => (cursor ? this.chain.getEvents({ cursor, filters, limit: 200 }) : first())).catch((e) => {
      if (!cursor || !/cursor|ledger range|startLedger/i.test(JSON.stringify(e) + (e as Error).message)) throw e;
      cursor = undefined;
      return first();
    });
    for (let i = 0; i < 60; i++) {
      await each(page.events as rpc.Api.EventResponse[]);
      this.db.setMeta(key, page.cursor);
      if (cursorLedger(page.cursor) >= latest - 1) return;
      const at = page.cursor;
      page = await patient(() => this.chain.getEvents({ cursor: at, filters, limit: 200 }));
    }
  }

  private async apply(events: rpc.Api.EventResponse[]) {
    // One read per thing, however many events name it. The last one's transaction is the one that made it what it is.
    const seen = new Map<string, () => Promise<unknown>>();
    for (const e of events) {
      const [kind, action, id, lock] = e.topic.map(native);
      const hash = e.txHash;
      if (kind === "clash") seen.set(`clash/${id}`, () => this.clash(String(id), hash));
      else if (kind === "squad") seen.set(`squad/${id}`, () => this.squad(String(id), hash));
      else if (kind === "royale") seen.set(`royale/${id}`, () => this.royale(String(id), hash));
      else if (kind === "room" && action === "create") seen.set(`room/${id}`, () => this.room(Number(id)));
      else if (kind === "room" && action === "settle")
        seen.set(`round/${id}/${lock}`, async () => {
          for (const b of this.facts.betsIn(Number(id), Number(lock))) await this.bet(b.room, b.lockTs, b.player);
          this.facts.roundsOver(Number(id), Number(lock), hash);
        });
    }
    for (const read of seen.values()) await read();
    const touched = new Set<string>();
    for (const e of events) {
      const [kind, , id] = e.topic.map(native);
      const c = kind === "clash" && this.facts.clashes.get(String(id));
      for (const s of c ? [this.facts.squadOfVault(c.creator), this.facts.squadOfVault(c.joiner)] : []) {
        if (!s) continue;
        touched.add(s.id);
        await this.vault({ squad: s.id, hash: e.txHash });
      }
    }
    if (touched.size) await this.record(...touched);
  }
}

/** A read of something that may not exist. The contract's own "no such thing" is an answer; silence isn't. */
async function asked<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return (await fn()) ?? null;
  } catch (e) {
    const text = (e as Error).message ?? "";
    if (/NotFound|NoSuchSquad|RoomNotFound/.test(text)) return null;
    console.error("[social] a read of testnet failed:", text.slice(0, 200));
    throw new Refused("CHAIN_DOWN", "Stellar testnet isn't answering, so this can't be checked right now. Try again in a moment.", { retryAfter: 5 });
  }
}

export const xlm = (stroops: string) => Number(BigInt(stroops) / (STROOPS / 100n)) / 100;
