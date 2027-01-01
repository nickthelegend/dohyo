/** High-level Agon API: one object per contract, reads plus write builders. */
import { Buffer } from "buffer";
import { Account, Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Handle, contractId, patient, server, type Tx } from "./chain.js";
import { QuickApi } from "./quick.js";
import { LiveApi } from "./live.js";
import { AgonError } from "./errors.js";
import { INCLUSION_FEE, growth, pay, plan, tooDear, type Make } from "./fees.js";
import { fund } from "./top-up.js";
import { TESTNET, RESOLUTION, STROOPS } from "./network.js";
import { SEASON, allSets, currentSet, fightSet, nth, roundSet, seasonSet, setsBetween, type Game, type GameSet } from "./sets.js";
import type {
  Bet, Clash, FighterStats, Market, PricePoint, Room, RoomStats, Round, Royale, RoyaleStats, SeasonStanding, SeasonSummary,
  Side, SquadOnChain, SquadRecord, Standing,
} from "./types.js";

const opt = <T>(v: T | null | undefined) => (v === null ? undefined : v);

/**
 * One game on every set of contracts it was ever on (sets.ts). A call about a fight goes to the contract that has it, and
 * whatever is new goes to today's. With `only`, all of it stays on one set: that is how the keeper looks after each.
 */
abstract class Routed {
  private readonly handles = new Map<string, Handle>();
  constructor(
    private readonly game: Game,
    private readonly source?: string,
    readonly only?: GameSet,
  ) {}
  /** Today's contract. */
  get h(): Handle {
    return this.at(currentSet());
  }
  protected at(set: GameSet): Handle {
    const id = (this.only ?? set)[this.game];
    let h = this.handles.get(id);
    if (!h) this.handles.set(id, (h = new Handle(this.game, id, this.source)));
    return h;
  }
  /** Today's first. */
  protected get sets(): GameSet[] {
    return this.only ? [this.only] : allSets();
  }
  protected each<T>(f: (h: Handle) => Promise<T>): Promise<T[]> {
    return Promise.all(this.sets.map((s) => f(this.at(s))));
  }
}

/** Records of the same thing on several contracts, added up. */
function added<T extends { [K in keyof T]: number | bigint }>([first, ...more]: T[]): T {
  const out = { ...first };
  for (const r of more) for (const k of Object.keys(out) as (keyof T)[]) out[k] = (typeof out[k] === "bigint" ? BigInt(out[k]) + BigInt(r[k]) : Number(out[k]) + Number(r[k])) as T[keyof T];
  return out;
}
/** Every page of one contract's list, newest first, up to `most`. */
async function pages<T extends { id: bigint }>(page: (before: bigint) => Promise<T[]>, most: number): Promise<T[]> {
  const out: T[] = [];
  for (let before = 0n; out.length < most; ) {
    const got = await page(before);
    out.push(...got);
    if (!got.length) break;
    before = BigInt(got[got.length - 1].id);
    if (before <= 1n) break;
  }
  return out.slice(0, most);
}

export class ClashApi extends Routed {
  constructor(source?: string, only?: GameSet) {
    super("clash", source, only);
  }
  private of(id: bigint | number) {
    return this.at(fightSet("clash", id));
  }
  get(id: bigint | number) {
    return this.of(id).read<Clash>("get", { id: BigInt(id) });
  }
  /** The newest clashes of every contract, at most 25. With `before`, those of its own contract below that number. */
  async list(before = 0n, limit = 25): Promise<Clash[]> {
    if (before) return this.of(before).read<Clash[]>("list", { before, limit });
    return newest(await this.each((h) => h.read<Clash[]>("list", { before: 0n, limit })), (c) => c.created_at).slice(0, limit);
  }
  /** Every clash, newest first: at most `most` from each contract. */
  async all(most = 400): Promise<Clash[]> {
    return newest(await this.each((h) => pages((before) => h.read<Clash[]>("list", { before, limit: 25 }), most)), (c) => c.created_at);
  }
  async count() {
    return (await this.each((h) => h.read<bigint>("count"))).reduce((n, x) => n + BigInt(x), 0n);
  }
  async stats(who: string) {
    return added(await this.each((h) => h.read<FighterStats>("stats", { who })));
  }
  open(p: { creator: string; a: Side; b?: Side; stake: bigint; startTs: number | bigint; rounds: number; invited?: string }): Promise<Tx<unknown>> {
    return this.h.build("open", {
      creator: p.creator,
      a: p.a,
      b: opt(p.b),
      stake: p.stake,
      start_ts: BigInt(p.startTs),
      rounds: p.rounds,
      invited: opt(p.invited),
    });
  }
  join(id: bigint, joiner: string, side: Side) {
    return this.of(id).build("join", { id, joiner, side });
  }
  cancel(id: bigint) {
    return this.of(id).build("cancel", { id });
  }
  settle(id: bigint) {
    return this.of(id).build("settle", { id });
  }
}
/** Lists of several contracts as one, newest first. */
function newest<T extends { id: bigint }>(lists: T[][], at: (x: T) => bigint): T[] {
  return lists.length === 1 ? lists[0] : lists.flat().sort((a, b) => Number(BigInt(at(b)) - BigInt(at(a))) || Number(BigInt(b.id) - BigInt(a.id)));
}

export class RoomsApi extends Routed {
  constructor(source?: string, only?: GameSet) {
    super("rooms", source, only);
  }
  private of(lockTs: number | bigint) {
    return this.at(roundSet(lockTs));
  }
  /** The contracts that had rounds in this season. */
  private during(season: bigint) {
    if (this.only) return [this.at(this.only)];
    const [from, to] = [Number(season) * SEASON, (Number(season) + 1) * SEASON];
    return [...new Set(setsBetween(from, to).map((x) => this.at(x)))];
  }
  room(id: number) {
    return this.h.read<Room>("room", { id });
  }
  rooms(before = 0, limit = 25) {
    return this.h.read<Room[]>("rooms", { before, limit });
  }
  round(room: number, lockTs: number | bigint) {
    return this.of(lockTs).read<Round>("round", { room_id: room, lock_ts: BigInt(lockTs) });
  }
  betOf(room: number, lockTs: number | bigint, player: string) {
    return this.of(lockTs).read<Bet | undefined>("bet_of", { room_id: room, lock_ts: BigInt(lockTs), player });
  }
  /** What a player has in today's room wallet. */
  async balance(player: string) {
    return BigInt(await this.h.read<bigint>("balance", { player }));
  }
  async stats(room: number, season: bigint, player: string) {
    return added(await Promise.all(this.during(season).map((h) => h.read<RoomStats>("stats", { room_id: room, season, player }))));
  }
  /** Everybody who played a room in a season, in no order. */
  async leaderboard(room: number, season: bigint, offset = 0, limit = 50) {
    const [first, ...more] = await Promise.all(this.during(season).map((h) => h.read<Standing[]>("leaderboard", { room_id: room, season, offset, limit })));
    const all = new Map(first.map((x) => [x.player, x]));
    for (const x of more.flat()) all.set(x.player, { player: x.player, stats: added([...(all.has(x.player) ? [all.get(x.player)!.stats] : []), x.stats]) });
    return [...all.values()];
  }
  async season() {
    return BigInt(await this.h.read<bigint>("season"));
  }
  createRoom(creator: string, name: string, market: Market, period: number) {
    return this.h.build("create_room", { creator, name, market, period: BigInt(period) });
  }
  deposit(player: string, amount: bigint) {
    return this.h.build("deposit", { player, amount });
  }
  withdraw(player: string, amount: bigint) {
    return this.h.build("withdraw", { player, amount });
  }
  /** What a player still has in the wallets of earlier Rooms contracts. Only they can take it out, with `takeBack`. */
  async leftBehind(player: string): Promise<bigint> {
    return (await this.earlier(player)).reduce((n, x) => n + x.has, 0n);
  }
  /** Sends XLM from an earlier Rooms contract back to its player. */
  async takeBack(player: string, amount: bigint) {
    const from = (await this.earlier(player)).find((x) => x.has >= amount);
    if (!from) throw new AgonError("There isn't that much left in one of the earlier room wallets.");
    return from.h.build("withdraw", { player, amount });
  }
  private earlier(player: string) {
    return Promise.all(this.sets.slice(1).map(async (s) => ({ h: this.at(s), has: BigInt(await this.at(s).read<bigint>("balance", { player })) })));
  }
  bet(player: string, room: number, lockTs: number | bigint, up: boolean, amount: bigint) {
    return this.of(lockTs).build("bet", { player, room_id: room, lock_ts: BigInt(lockTs), up, amount });
  }
  settle(room: number, lockTs: number | bigint) {
    return this.of(lockTs).build("settle", { room_id: room, lock_ts: BigInt(lockTs) });
  }
}

export class RoyaleApi extends Routed {
  constructor(source?: string, only?: GameSet) {
    super("royale", source, only);
  }
  private of(id: bigint | number) {
    return this.at(fightSet("royale", id));
  }
  get(id: bigint | number) {
    return this.of(id).read<Royale>("get", { id: BigInt(id) });
  }
  /** The newest royales of every contract, at most 20. With `before`, those of its own contract below that number. */
  async list(before = 0n, limit = 20): Promise<Royale[]> {
    if (before) return this.of(before).read<Royale[]>("list", { before, limit });
    return newest(await this.each((h) => h.read<Royale[]>("list", { before: 0n, limit })), (r) => r.start_ts).slice(0, limit);
  }
  /** How many there have been, on every contract. Royale doesn't say it, so it comes from each one's last number. */
  async count() {
    const last = (await this.each((h) => h.read<Royale[]>("list", { before: 0n, limit: 1 }))).flat();
    return last.reduce((n, r) => n + nth("royale", r.id), 0);
  }
  async stats(who: string) {
    return added(await this.each((h) => h.read<RoyaleStats>("stats", { who })));
  }
  create(p: { creator: string; stake: bigint; startTs: number | bigint; maxPlayers: number; pool: Market[]; pick?: number }) {
    return this.h.build("create", {
      creator: p.creator,
      stake: p.stake,
      start_ts: BigInt(p.startTs),
      max_players: p.maxPlayers,
      pool: p.pool,
      pick: opt(p.pick),
    });
  }
  join(id: bigint, player: string, pick?: number) {
    return this.of(id).build("join", { id, player, pick: opt(pick) });
  }
  cancel(id: bigint) {
    return this.of(id).build("cancel", { id });
  }
  /** `signature`: drand's uncompressed 96-byte G1 signature for the draw round, if not yet on the beacon. */
  start(id: bigint, signature?: Uint8Array) {
    return this.of(id).build("start", { id, signature: signature ? Buffer.from(signature) : undefined });
  }
  advance(id: bigint) {
    return this.of(id).build("advance", { id });
  }
}

/** The weekly leaderboard the contract computes from Clash and Royale results, and its sponsor pot. */
export class SeasonApi extends Routed {
  constructor(source?: string, only?: GameSet) {
    super("season", source, only);
  }
  private of(season: bigint) {
    return this.at(seasonSet(season));
  }
  async season() {
    return BigInt(await this.h.read<bigint>("season"));
  }
  summary(season: bigint) {
    return this.of(season).read<SeasonSummary>("summary", { season });
  }
  board(season: bigint) {
    return this.of(season).read<SeasonStanding[]>("board", { season });
  }
  score(season: bigint, who: string) {
    return this.of(season).read<SeasonStanding>("score", { season, who });
  }
  recorded(royale: boolean, ids: bigint[]) {
    return this.h.read<boolean[]>("recorded", { royale, ids });
  }
  /** House-bot names by address, in order; null for a player. A bot on an earlier contract is still a bot. */
  async houseNames(who: string[]) {
    const lists = await this.each((h) => h.read<(string | null | undefined)[]>("house_names", { who }));
    return who.map((_, i) => lists.map((l) => l[i]).find(Boolean) ?? null);
  }
  sponsor(from: string, season: bigint, amount: bigint) {
    return this.of(season).build("sponsor", { from, season, amount });
  }
  recordClash(id: bigint) {
    return this.h.build("record_clash", { id });
  }
  recordRoyale(id: bigint) {
    return this.h.build("record_royale", { id });
  }
  close(season: bigint) {
    return this.of(season).build("close", { season });
  }
  declareHouse(bot: string, name: string) {
    return this.h.build("declare_house", { bot, name });
  }
}

const NO_FIGHTS: FighterStats = { fights: 0, wins: 0, losses: 0, draws: 0, staked: 0n, returned: 0n };

/** The on-chain squad registry: members, invites, and the 2-of-3 vault it deploys on the third join. */
export class SquadsApi {
  readonly h: Handle;
  private readonly clash: ClashApi;
  constructor(source?: string) {
    this.h = new Handle("squads", contractId("squads"), source);
    this.clash = new ClashApi(source);
  }
  get(id: bigint | number) {
    return this.h.read<SquadOnChain>("get", { id: BigInt(id) });
  }
  list(before = 0n, limit = 25) {
    return this.h.read<SquadOnChain[]>("list", { before: BigInt(before), limit });
  }
  of(who: string) {
    return this.h.read<bigint[]>("of", { who });
  }
  async ofVault(vault: string) {
    return (await this.h.read<bigint | undefined>("of_vault", { vault })) ?? undefined;
  }
  /** The vault's XLM and its fights. The contract itself only knows the first Clash contract's, so later ones are added. */
  async record(id: bigint | number, vault?: string | null): Promise<SquadRecord> {
    const r = await this.h.read<SquadRecord>("record", { id: BigInt(id) });
    if (allSets().length === 1) return r;
    const v = vault ?? (await this.get(id)).vault;
    return v ? { ...r, stats: await this.clash.stats(v) } : r;
  }
  /**
   * The same for many vaults at once, by vault. It reads the entries behind those answers straight from the ledger, up
   * to two hundred in one request, where `record` asks a contract for each squad.
   */
  async records(vaults: readonly string[]): Promise<Map<string, SquadRecord>> {
    const entry = (contract: string, name: string, who: string) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(contract).toScAddress(), key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), new Address(who).toScVal()]), durability: xdr.ContractDataDurability.persistent }));
    const out = new Map<string, SquadRecord>();
    const sets = allSets();
    const some = Math.floor(200 / (1 + sets.length));
    for (let i = 0; i < vaults.length; i += some) {
      const part = vaults.slice(i, i + some);
      const asked = part.map((v) => [entry(TESTNET.xlm, "Balance", v), ...sets.map((s) => entry(s.clash, "Stats", v))]);
      const { entries } = await patient(() => server.getLedgerEntries(...asked.flat()));
      const found = new Map(entries.map((e) => [e.key.toXDR("base64"), e.val.type === "contractData" ? (scValToNative(e.val.contractData.val) as unknown) : undefined]));
      const value = <T>(k: xdr.LedgerKey) => found.get(k.toXDR("base64")) as T | undefined;
      // An entry that isn't there was never written: the contracts answer zero for it.
      part.forEach((v, n) => out.set(v, { balance: value<{ amount: bigint }>(asked[n][0])?.amount ?? 0n, stats: added(asked[n].slice(1).map((k) => value<FighterStats>(k) ?? { ...NO_FIGHTS })) }));
    }
    return out;
  }
  create(p: { founder: string; name: string; memberName: string; key: Uint8Array; invite: Uint8Array }) {
    return this.h.build("create", { founder: p.founder, name: p.name, member_name: p.memberName, key: Buffer.from(p.key), invite: Buffer.from(p.invite) });
  }
  join(p: { id: bigint; who: string; name: string; key: Uint8Array; pass: Uint8Array }) {
    return this.h.build("join", { id: p.id, who: p.who, name: p.name, key: Buffer.from(p.key), pass: Buffer.from(p.pass) });
  }
  newInvite(id: bigint, invite: Uint8Array) {
    return this.h.build("new_invite", { id, invite: Buffer.from(invite) });
  }
  remove(id: bigint, by: string, who: string) {
    return this.h.build("remove", { id, by, who });
  }
}

/** The bytes an invite key signs to let `who` into squad `id` (the contract's `invite_message`). */
export function inviteMessage(id: bigint | number, who: string, registry = contractId("squads")): Uint8Array {
  return new Uint8Array(
    xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol("agon_invite"),
      new Address(registry).toScVal(),
      nativeToScVal(BigInt(id), { type: "u64" }),
      new Address(who).toScVal(),
    ]).toXDR(),
  );
}

/** One publish as Reflector stores it: a bit per asset that has a price, then only those prices, in the same order. */
export interface Published {
  mask: Uint8Array;
  prices: bigint[];
}
export function unmask({ mask, prices }: Published): [asset: number, price: bigint][] {
  const out: [number, bigint][] = [];
  for (let i = 0; i < mask.length * 8 && out.length < prices.length; i++) if (mask[i >> 3] & (1 << (i & 7))) out.push([i, BigInt(prices[out.length])]);
  return out;
}

/** Reflector reads (simulations). */
export class Oracle {
  private handles = new Map<number, Handle>();
  private h(feed: number) {
    let h = this.handles.get(feed);
    if (!h) {
      const id = feed === 0 ? TESTNET.feeds.crypto : TESTNET.feeds.fx;
      h = new Handle("reflector", id);
      this.handles.set(feed, h);
    }
    return h;
  }
  private asset(m: Market) {
    return { tag: "Other", values: [m.symbol] };
  }
  async last(m: Market): Promise<PricePoint | null> {
    const r = await this.h(m.feed).read<PricePoint | undefined>("lastprice", { asset: this.asset(m) });
    return r ? { price: BigInt(r.price), timestamp: BigInt(r.timestamp) } : null;
  }
  /** The price published at exactly `ts` (a 300 s boundary), or null if there is none. */
  async at(m: Market, ts: number | bigint): Promise<PricePoint | null> {
    const r = await this.h(m.feed).read<PricePoint | undefined>("price", { asset: this.asset(m), timestamp: BigInt(ts) });
    if (!r || BigInt(r.timestamp) !== BigInt(ts)) return null;
    return { price: BigInt(r.price), timestamp: BigInt(r.timestamp) };
  }
  /** Recent prices, newest first (Reflector testnet answers up to ~20 records). */
  async history(m: Market, records = 12): Promise<PricePoint[]> {
    const r = await this.h(m.feed).read<PricePoint[] | undefined>("prices", { asset: this.asset(m), records: Math.min(20, records) });
    return (r ?? []).map((p) => ({ price: BigInt(p.price), timestamp: BigInt(p.timestamp) }));
  }
  /**
   * Every asset of a feed at each of these times, oldest first. Reflector keeps one entry per publish with all its
   * prices in it, so a day of the whole feed is two reads instead of one call per price. Times it has nothing for
   * are left out.
   */
  async board(feed: number, times: number[]): Promise<Map<string, PricePoint[]>> {
    const contract = new Address(feed === 0 ? TESTNET.feeds.crypto : TESTNET.feeds.fx).toScAddress();
    this.names[feed] ??= this.h(feed).read<{ values: string[] }[]>("assets").then((l) => l.map((a) => a.values[0]));
    const names = await this.names[feed].catch((e: unknown) => {
      delete this.names[feed];
      throw e;
    });
    const keys = [...new Set(times)].map((t) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key: nativeToScVal(BigInt(t) * 1000n, { type: "u64" }), durability: xdr.ContractDataDurability.temporary })));
    const sheets: xdr.LedgerKey[][] = [];
    for (let i = 0; i < keys.length; i += 200) sheets.push(keys.slice(i, i + 200));
    const got = (await Promise.all(sheets.map((k) => patient(() => server.getLedgerEntries(...k))))).flatMap((r) => r.entries);
    const out = new Map<string, PricePoint[]>();
    for (const e of got) {
      if (e.val.type !== "contractData") continue;
      const timestamp = (scValToNative(e.val.contractData.key) as bigint) / 1000n;
      for (const [i, price] of unmask(scValToNative(e.val.contractData.val) as Published)) {
        const list = out.get(names[i]) ?? [];
        list.push({ price, timestamp });
        out.set(names[i], list);
      }
    }
    for (const l of out.values()) l.sort((x, y) => Number(x.timestamp - y.timestamp));
    return out;
  }
  private names: Record<number, Promise<string[]>> = {};
  async lastTimestamp(feed = 0): Promise<number> {
    return Number(await this.h(feed).read<bigint>("last_timestamp"));
  }
}

export class Agon {
  readonly clash: ClashApi;
  readonly rooms: RoomsApi;
  readonly royale: RoyaleApi;
  readonly season: SeasonApi;
  readonly squads: SquadsApi;
  readonly oracle = new Oracle();
  /** With `only`, every call stays on that set of contracts. */
  constructor(
    readonly source: string = TESTNET.readAccount,
    readonly only?: GameSet,
  ) {
    this.clash = new ClashApi(source, only);
    this.rooms = new RoomsApi(source, only);
    this.royale = new RoyaleApi(source, only);
    this.season = new SeasonApi(source, only);
    this.squads = new SquadsApi(source);
  }
  private quickApi?: QuickApi;
  /** The quick bout. Ask `hasQuick()` first: without a contract this throws. */
  get quick(): QuickApi {
    return (this.quickApi ??= new QuickApi(this.source));
  }
  private liveApi?: LiveApi;
  /** The Live bout. Ask `hasLive()` first: without a contract this throws. */
  get live(): LiveApi {
    return (this.liveApi ??= new LiveApi(this.source));
  }
  /** One for every set of contracts, today's first. */
  each(): Agon[] {
    return allSets().map((s) => new Agon(this.source, s));
  }
}

/**
 * Every corner, seat and bet closes this many seconds before its opening bell.
 *
 * Reflector's price at a bell is the average of the five minutes before it, so it gives itself away while they run:
 * picking the side it leans to wins six rounds in ten one minute before the bell, and half of them four minutes before
 * (scripts/late-pick.ts, TESTING.md).
 */
export const JOIN_LEAD = 240;
/** When a fight, a royale or a room round whose opening bell is at `startTs` stops taking anybody. */
export const closesAt = (startTs: number | bigint): number => Number(startTs) - JOIN_LEAD;
/** A corner or a seat that is kept for a friend goes to a house bot this many seconds before joining closes. */
export const HOLD_UNTIL = 40;
/**
 * How far away the first bell of a fight or a royale for friends is, at least: half a minute for the opener's passkey and
 * the ledger it lands in, four whole minutes for the friend, then a house bot may come, then joining closes.
 */
export const FRIEND_LEAD = 30 + 240 + HOLD_UNTIL + JOIN_LEAD;
/** Until when a corner or a seat is there for a person: until a house bot may take it, or, if none may, until joining closes. */
export const personUntil = (startTs: number | bigint, bots: boolean): number => closesAt(startTs) - (bots ? HOLD_UNTIL : 0);
/** The room round that still takes bets: the next lock at least `leadSeconds` away. */
export const openRound = (period: number, nowSec = Math.floor(Date.now() / 1000), leadSeconds = JOIN_LEAD): number => Math.ceil((nowSec + leadSeconds) / period) * period;

/** The next 300 s boundary at least `leadSeconds` from now. */
export function nextBoundary(leadSeconds = 30, nowSec = Math.floor(Date.now() / 1000)): number {
  return Math.ceil((nowSec + leadSeconds) / RESOLUTION) * RESOLUTION;
}

export function statusOf(s: { tag: string } | string): string {
  return typeof s === "string" ? s : s.tag;
}

/** XLM balance (stroops) of any account or contract, read from the native SAC. */
export async function xlmBalance(address: string): Promise<bigint> {
  const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(TESTNET.xlm).call("balance", new Address(address).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await patient(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new AgonError(`balance read failed: ${sim.error}`);
  return BigInt(scValToNative(sim.result!.retval) as bigint);
}

/**
 * Gives a smart account the XLM of a fresh friendbot account. That account pays for the transfer itself, so it keeps
 * back what the network asks today: a fixed 5 XLM was too little once testnet storage rent went up.
 */
export async function fundFromFriendbot(to: string): Promise<{ hash: string; amount: bigint }> {
  const temp = Keypair.random();
  await fund(server, TESTNET.friendbot, temp.publicKey());
  return fundFromKey(to, temp);
}

/** Move test funds into a passkey account. The source pays its own fee and keeps a reserve. */
export async function fundFromKey(to: string, temp: Keypair): Promise<{ hash: string; amount: bigint }> {
  const from = temp.publicKey();
  const balance = async () => BigInt((await patient(() => server.getAccountEntry(from))).balance);
  let amount = (await balance()) - 10n * STROOPS;
  if (amount <= 0n) throw new Error("This test key has too little left to move.");
  const build = async () => {
    const tx = new TransactionBuilder(await server.getAccount(from), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase })
      .addOperation(new Contract(TESTNET.xlm).call("transfer", new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })))
      .setTimeout(60)
      .build();
    const sim = await patient(() => server.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim)) throw new AgonError(`The test XLM couldn't be sent: ${sim.error.split("\n")[0]}`);
    return { tx, sim };
  };
  const make: Make = async (before) => {
    const have = await balance(); // a first try that failed has cost a little
    for (;;) {
      const b = await build();
      const asked = BigInt(b.sim.minResourceFee);
      const fee = plan(asked, have, 0, growth(asked, before)).fee + INCLUSION_FEE;
      // The whole fee is taken before the transfer runs, and an account has to keep 1 XLM. Whole XLM only, one spare.
      if (amount + fee + STROOPS <= have) return b;
      amount = ((have - fee) / STROOPS - 2n) * STROOPS;
      if (amount <= 0n) throw tooDear(asked);
    }
  };
  const { hash, got } = await pay(server, temp, make, { maxTopUps: 0 });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new AgonError(`The test XLM didn't arrive (${got.status} ${hash}). Try again.`);
  return { hash, amount };
}
