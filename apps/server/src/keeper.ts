/**
 * Keeper: calls the permissionless settle / start / advance / record / close
 * entry points when their time has come. It has no special rights; anyone can
 * make these calls, and the result depends only on Reflector and drand data.
 */
import { WeeklyPrize } from "./prize.ts";
import { Keypair, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  Agon, Handle, INCLUSION_FEE, networkFee, withMargin, spendable, LOST_RACE, SEASON, TESTNET, fetchRound, fightSet, seasonSet, sendWithKeypair, statusOf, uncompressG1, AgonError, type GameSet, type Royale, type Tx,
} from "@dohyo/sdk";

export interface KeeperLog {
  at: string;
  action: string;
  hash?: string;
  note?: string;
}

const REFLECTOR_LAG = 20; // seconds after a boundary before the price is usually published

/** Only the contract's own no is final. Too dear today, or no answer, is worth asking again: points count until the season closes. */
export const isFinal = (e: unknown) => e instanceof AgonError && e.code !== undefined;

/** One set of contracts, and how far the keeper is with it. What began on an earlier set still ends and pays there. */
interface Watch {
  set: GameSet;
  agon: Agon;
  cursorLedger: number;
  /** Rounds that have bets and are not settled. */
  rounds: Map<string, { room: number; lock: number; period: number }>;
  swept: boolean;
  /** Every fight was looked at for the season, not only the newest. */
  counted: boolean;
  /** Fights already recorded for the season, or that never will be. */
  recorded: Set<string>;
  /** House bots this Season contract knows as bots. */
  bots: Set<string>;
  pots: Map<bigint, { at: number; pot: bigint }>;
  closeCheckedAt: number;
}

export class Keeper {
  readonly agon: Agon;
  readonly log: KeeperLog[] = [];
  private server = new rpc.Server(TESTNET.rpcUrl);
  private busy = false;
  private readonly prize = new WeeklyPrize();
  private readonly watches: Watch[];

  /** `isHouse` spares a transaction: a fight between two house bots never scores. */
  constructor(
    readonly kp: Keypair,
    private isHouse: (address: string) => boolean = () => false,
  ) {
    this.agon = new Agon(kp.publicKey());
    this.watches = this.agon.each().map((agon) => ({
      set: agon.only!, agon, cursorLedger: 0, rounds: new Map(), swept: false, counted: false, recorded: new Set(), bots: new Set(), pots: new Map(), closeCheckedAt: 0,
    }));
  }

  private note(action: string, hash?: string, note?: string) {
    const e = { at: new Date().toISOString(), action, hash, note };
    this.log.unshift(e);
    this.log.length = Math.min(this.log.length, 200);
    console.log(`[keeper] ${action}${hash ? " " + hash : ""}${note ? " (" + note + ")" : ""}`);
  }

  /** Looks every 15 s, and every 4 s in the minute after a bell, when Reflector's price is about to land. */
  start(slowMs = 15_000, fastMs = 4_000) {
    let last = 0;
    const tick = async () => {
      const afterBell = this.now() % 300;
      if (this.busy || (Date.now() - last < slowMs && !(afterBell >= 20 && afterBell < 80))) return;
      this.busy = true;
      last = Date.now();
      await this.tick();
      this.busy = false;
    };
    void tick();
    return setInterval(tick, fastMs);
  }

  /** One round over every set. Trouble with one doesn't hold up the others. */
  async tick() {
    for (const w of this.watches) {
      try {
        await this.scanRoomEvents(w);
        await this.clashes(w);
        await this.rounds(w);
        await this.royales(w);
        await this.season(w);
      } catch (e) {
        console.error("[keeper] tick failed:", (e as Error).message);
      }
    }
  }

  private now() {
    return Math.floor(Date.now() / 1000);
  }

  /** The newest clashes; once per start every clash, in case fights ended while no keeper was running. */
  private async listClashes(w: Watch) {
    if (w.swept) return w.agon.clash.list();
    const list = await w.agon.clash.all(1_000);
    w.swept = true;
    return list;
  }

  private async clashes(w: Watch) {
    for (const c of await this.listClashes(w)) {
      // Nobody took the corner before the bell: from then on the contract lets anyone send the stake back.
      if (statusOf(c.status) === "Open" && this.now() >= Number(c.start_ts) + REFLECTOR_LAG) {
        await this.try(`refund clash #${c.id}, nobody joined`, async () => this.send(w.agon.clash.h, await w.agon.clash.cancel(c.id)));
        continue;
      }
      if (statusOf(c.status) !== "Matched") continue;
      const end = Number(c.start_ts) + 300 * c.rounds;
      if (this.now() < end + REFLECTOR_LAG) continue;
      await this.try(`settle clash #${c.id}`, async () => this.send(w.agon.clash.h, await w.agon.clash.settle(c.id)));
    }
  }

  /** Finds rounds with bets from the rooms contract's `bet` events. */
  private async scanRoomEvents(w: Watch) {
    const latest = (await this.server.getLatestLedger()).sequence;
    if (!w.cursorLedger) w.cursorLedger = Math.max(1, latest - 2_000);
    const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [w.set.rooms] }];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await this.server.getEvents(
        cursor ? { cursor, filters, limit: 200 } : { startLedger: w.cursorLedger, filters, limit: 200 },
      );
      for (const ev of res.events) {
        const topics = ev.topic.map((t: xdr.ScVal) => scValToNative(t));
        if (topics[0] === "room" && topics[1] === "bet") {
          const room = Number(topics[2]);
          const lock = Number(topics[3]);
          const key = `${room}:${lock}`;
          if (!w.rounds.has(key)) {
            const r = await w.agon.rooms.room(room);
            w.rounds.set(key, { room, lock, period: Number(r.period) });
          }
        }
      }
      if (res.events.length < 200) break;
      cursor = res.cursor;
    }
    w.cursorLedger = latest;
  }

  private async rounds(w: Watch) {
    for (const [key, r] of w.rounds) {
      if (this.now() < r.lock + r.period + REFLECTOR_LAG) continue;
      const round = await w.agon.rooms.round(r.room, r.lock);
      if (statusOf(round.status) !== "Open") {
        w.rounds.delete(key);
        continue;
      }
      const ok = await this.try(`settle room ${r.room} round ${r.lock}`, async () =>
        this.send(w.agon.rooms.h, await w.agon.rooms.settle(r.room, r.lock)),
      );
      if (ok) w.rounds.delete(key);
    }
  }

  private async royales(w: Watch) {
    for (const r of await w.agon.royale.list()) {
      const st = statusOf(r.status);
      if (st === "Open" && this.now() >= Number(r.start_ts) + 8) await this.startRoyale(w, r);
      if (st === "Live" && this.now() >= Number(r.start_ts) + 300 * (r.round + 1) + REFLECTOR_LAG) {
        await this.try(`advance royale #${r.id} round ${r.round + 1}`, async () =>
          this.send(w.agon.royale.h, await w.agon.royale.advance(r.id)),
        );
      }
    }
  }

  /**
   * Puts finished fights on the season leaderboard, and closes a season once it can pay out. A Season contract reads the
   * fights of its own set and of those before it, so a week that saw a change of contracts is scored whole by the later
   * one. An earlier one still gets its fights while it has a pot to pay.
   */
  private async season(w: Watch) {
    const api = w.agon.season;
    const week = await api.season();
    if (seasonSet(week) === w.set) {
      const payer = this.kp.publicKey();
      const label = `Sponsor season ${week} with test XLM`;
      try {
        const sent = await this.prize.check(week, this.now(), payer, process.env.DOHYO_WEEKLY_XLM,
          () => api.summary(week), async (amount, check) => {
            const enough = async (fee: bigint) => {
              if (await spendable(this.server, payer) < amount + fee) throw Error("The keeper needs more test XLM for the weekly prize.");
            };
            await enough(0n);
            const tx = await api.sponsor(payer, week, amount);
            return sendWithKeypair(api.h, tx, this.kp, async (built) => {
              await enough(INCLUSION_FEE + withMargin(networkFee(built)));
              await check();
            });
          });
        if (sent) this.note(label, sent.hash);
      } catch (e) {
        this.note(label, undefined, e instanceof Error ? e.message.slice(0, 180) : "Could not fund the weekly prize.");
      }
    }
    const reads = async (end: number) => {
      const n = BigInt(Math.floor(end / SEASON));
      return n >= week - 1n && (seasonSet(n) === w.set || (await this.pot(w, n)) > 0n);
    };
    const [clashes, royales] = [w.counted ? await this.agon.clash.list() : await this.agon.clash.all(), await this.agon.royale.list()];
    const todo: { key: string; royale: boolean; id: bigint; players: string[] }[] = [];
    for (const c of clashes) {
      const key = `c${c.id}`;
      if (!["Settled", "Refunded"].includes(statusOf(c.status)) || !c.joiner || (this.isHouse(c.creator) && this.isHouse(c.joiner)) || w.recorded.has(key)) continue;
      if (fightSet("clash", c.id).firstClash <= w.set.firstClash && (await reads(Number(c.start_ts) + 300 * c.rounds))) todo.push({ key, royale: false, id: c.id, players: [c.creator, c.joiner] });
    }
    for (const r of royales) {
      const key = `r${r.id}`;
      if (statusOf(r.status) !== "Finished" || w.recorded.has(key)) continue;
      if (fightSet("royale", r.id).firstRoyale <= w.set.firstRoyale && (await reads(Number(r.start_ts) + 300 * r.round))) todo.push({ key, royale: true, id: r.id, players: r.entries.map((e) => e.player) });
    }
    // A bot this contract doesn't know yet would score, and could never be made a bot afterwards.
    const bots = [...new Set(todo.flatMap((t) => t.players))].filter((a) => this.isHouse(a) && !w.bots.has(a));
    if (bots.length) (await api.houseNames(bots)).forEach((name, i) => name && w.bots.add(bots[i]));
    const known = todo.filter((t) => t.players.every((a) => !this.isHouse(a) || w.bots.has(a)));
    for (const royale of [false, true]) {
      const some = known.filter((t) => t.royale === royale);
      for (let i = 0; i < some.length; i += 25) {
        const part = some.slice(i, i + 25);
        const done = await api.recorded(royale, part.map((t) => t.id));
        for (const [k, t] of part.entries()) await this.record(w, t.key, done[k], `record ${royale ? "royale" : "clash"} #${t.id} for the season`, () => (royale ? api.recordRoyale(t.id) : api.recordClash(t.id)));
      }
    }
    if (known.length === todo.length) w.counted = true;

    if (Date.now() - w.closeCheckedAt < 5 * 60_000) return;
    w.closeCheckedAt = Date.now();
    const last = week - 1n;
    const s = await api.summary(last);
    if (s.closed_at !== 0n || BigInt(this.now()) < s.closes_at) return;
    if (s.pot === 0n && (await api.board(last)).length === 0) return;
    await this.try(`close season ${last} and pay its prizes`, async () => this.send(api.h, await api.close(last)));
  }
  /** What a season's pot on this set holds, asked at most every five minutes. */
  private async pot(w: Watch, season: bigint): Promise<bigint> {
    const had = w.pots.get(season);
    if (had && Date.now() - had.at < 5 * 60_000) return had.pot;
    const pot = BigInt((await w.agon.season.summary(season)).pot);
    w.pots.set(season, { at: Date.now(), pot });
    return pot;
  }

  private async record(w: Watch, key: string, done: boolean, action: string, build: () => Promise<Tx>) {
    w.recorded.add(key);
    if (done) return;
    await this.try(action, async () => {
      try {
        return await this.send(w.agon.season.h, await build());
      } catch (e) {
        if (!isFinal(e)) setTimeout(() => w.recorded.delete(key), 10 * 60_000).unref();
        throw e;
      }
    });
  }

  private async startRoyale(w: Watch, r: Royale) {
    let sig: Uint8Array | undefined;
    if (r.entries.length >= 2) {
      const d = await fetchRound(Number(r.draw_round));
      sig = uncompressG1(d.signature);
    }
    await this.try(`start royale #${r.id} (drand round ${r.draw_round})`, async () =>
      this.send(w.agon.royale.h, await w.agon.royale.start(r.id, sig)),
    );
  }

  private send(h: Handle, tx: Tx) {
    return sendWithKeypair(h, tx, this.kp);
  }

  private async try(action: string, fn: () => Promise<{ hash: string }>): Promise<boolean> {
    try {
      const s = await fn();
      this.note(action, s.hash);
      return true;
    } catch (e) {
      const msg = e instanceof AgonError ? e.message : (e as Error).message;
      // Not ready yet, or another keeper got there first.
      if (msg.startsWith(LOST_RACE) || /OraclePending|TooEarly|DrawPending|AlreadySettled|NotOpen|AlreadyRecorded|SeasonClosed/.test(msg)) return false;
      this.note(action, undefined, `failed: ${msg.slice(0, 160)}`);
      return false;
    }
  }
}
