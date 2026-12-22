/** High-level Agon API: one object per contract, reads plus write builders. */
import { Buffer } from "buffer";
import { Account, Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Handle, contractId, patient, server, type Tx } from "./chain.js";
import { AgonError } from "./errors.js";
import { INCLUSION_FEE, growth, pay, plan, tooDear, type Make } from "./fees.js";
import { fund } from "./top-up.js";
import { TESTNET, RESOLUTION, STROOPS } from "./network.js";
import type {
  Bet, Clash, FighterStats, Market, PricePoint, Room, RoomStats, Round, Royale, RoyaleStats, SeasonStanding, SeasonSummary,
  Side, SquadOnChain, SquadRecord, Standing,
} from "./types.js";

const opt = <T>(v: T | null | undefined) => (v === null ? undefined : v);

export class ClashApi {
  readonly h: Handle;
  constructor(source?: string) {
    this.h = new Handle("clash", contractId("clash"), source);
  }
  get(id: bigint | number) {
    return this.h.read<Clash>("get", { id: BigInt(id) });
  }
  list(before = 0n, limit = 25) {
    return this.h.read<Clash[]>("list", { before: BigInt(before), limit });
  }
  async count() {
    return BigInt(await this.h.read<bigint>("count"));
  }
  stats(who: string) {
    return this.h.read<FighterStats>("stats", { who });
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
    return this.h.build("join", { id, joiner, side });
  }
  cancel(id: bigint) {
    return this.h.build("cancel", { id });
  }
  settle(id: bigint) {
    return this.h.build("settle", { id });
  }
}

export class RoomsApi {
  readonly h: Handle;
  constructor(source?: string) {
    this.h = new Handle("rooms", contractId("rooms"), source);
  }
  room(id: number) {
    return this.h.read<Room>("room", { id });
  }
  rooms(before = 0, limit = 25) {
    return this.h.read<Room[]>("rooms", { before, limit });
  }
  round(room: number, lockTs: number | bigint) {
    return this.h.read<Round>("round", { room_id: room, lock_ts: BigInt(lockTs) });
  }
  betOf(room: number, lockTs: number | bigint, player: string) {
    return this.h.read<Bet | undefined>("bet_of", { room_id: room, lock_ts: BigInt(lockTs), player });
  }
  async balance(player: string) {
    return BigInt(await this.h.read<bigint>("balance", { player }));
  }
  stats(room: number, season: bigint, player: string) {
    return this.h.read<RoomStats>("stats", { room_id: room, season, player });
  }
  leaderboard(room: number, season: bigint, offset = 0, limit = 50) {
    return this.h.read<Standing[]>("leaderboard", { room_id: room, season, offset, limit });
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
  bet(player: string, room: number, lockTs: number | bigint, up: boolean, amount: bigint) {
    return this.h.build("bet", { player, room_id: room, lock_ts: BigInt(lockTs), up, amount });
  }
  settle(room: number, lockTs: number | bigint) {
    return this.h.build("settle", { room_id: room, lock_ts: BigInt(lockTs) });
  }
}

export class RoyaleApi {
  readonly h: Handle;
  constructor(source?: string) {
    this.h = new Handle("royale", contractId("royale"), source);
  }
  get(id: bigint | number) {
    return this.h.read<Royale>("get", { id: BigInt(id) });
  }
  list(before = 0n, limit = 20) {
    return this.h.read<Royale[]>("list", { before: BigInt(before), limit });
  }
  stats(who: string) {
    return this.h.read<RoyaleStats>("stats", { who });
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
    return this.h.build("join", { id, player, pick: opt(pick) });
  }
  cancel(id: bigint) {
    return this.h.build("cancel", { id });
  }
  /** `signature`: drand's uncompressed 96-byte G1 signature for the draw round, if not yet on the beacon. */
  start(id: bigint, signature?: Uint8Array) {
    return this.h.build("start", { id, signature: signature ? Buffer.from(signature) : undefined });
  }
  advance(id: bigint) {
    return this.h.build("advance", { id });
  }
}

/** The weekly leaderboard the contract computes from Clash and Royale results, and its sponsor pot. */
export class SeasonApi {
  readonly h: Handle;
  constructor(source?: string) {
    this.h = new Handle("season", contractId("season"), source);
  }
  async season() {
    return BigInt(await this.h.read<bigint>("season"));
  }
  summary(season: bigint) {
    return this.h.read<SeasonSummary>("summary", { season });
  }
  board(season: bigint) {
    return this.h.read<SeasonStanding[]>("board", { season });
  }
  score(season: bigint, who: string) {
    return this.h.read<SeasonStanding>("score", { season, who });
  }
  recorded(royale: boolean, ids: bigint[]) {
    return this.h.read<boolean[]>("recorded", { royale, ids });
  }
  /** House-bot names by address, in order; null for a player. */
  houseNames(who: string[]) {
    return this.h.read<(string | null | undefined)[]>("house_names", { who });
  }
  sponsor(from: string, season: bigint, amount: bigint) {
    return this.h.build("sponsor", { from, season, amount });
  }
  recordClash(id: bigint) {
    return this.h.build("record_clash", { id });
  }
  recordRoyale(id: bigint) {
    return this.h.build("record_royale", { id });
  }
  close(season: bigint) {
    return this.h.build("close", { season });
  }
  declareHouse(bot: string, name: string) {
    return this.h.build("declare_house", { bot, name });
  }
}

/** The on-chain squad registry: members, invites, and the 2-of-3 vault it deploys on the third join. */
export class SquadsApi {
  readonly h: Handle;
  constructor(source?: string) {
    this.h = new Handle("squads", contractId("squads"), source);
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
  record(id: bigint | number) {
    return this.h.read<SquadRecord>("record", { id: BigInt(id) });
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
  constructor(readonly source: string = TESTNET.readAccount) {
    this.clash = new ClashApi(source);
    this.rooms = new RoomsApi(source);
    this.royale = new RoyaleApi(source);
    this.season = new SeasonApi(source);
    this.squads = new SquadsApi(source);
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
  const from = temp.publicKey();
  await fund(server, TESTNET.friendbot, from);
  const balance = async () => BigInt((await patient(() => server.getAccountEntry(from))).balance);
  let amount = (await balance()) - 10n * STROOPS;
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
