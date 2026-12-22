/**
 * Keeper: calls the permissionless settle / start / advance / record / close
 * entry points when their time has come. It has no special rights; anyone can
 * make these calls, and the result depends only on Reflector and drand data.
 */
import { Keypair, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  Agon, DEPLOYMENT, Handle, KEEPER_CAP, LOST_RACE, TESTNET, fetchRound, sendWithKeypair, statusOf, uncompressG1, AgonError, type Royale, type Tx,
} from "@agon/sdk";

export interface KeeperLog {
  at: string;
  action: string;
  hash?: string;
  note?: string;
}

const REFLECTOR_LAG = 20; // seconds after a boundary before the price is usually published

/** Only the contract's own no is final. Too dear today, or no answer, is worth asking again: points count until the season closes. */
export const isFinal = (e: unknown) => e instanceof AgonError && e.code !== undefined;

export class Keeper {
  readonly agon: Agon;
  readonly log: KeeperLog[] = [];
  private server = new rpc.Server(TESTNET.rpcUrl);
  private cursorLedger = 0;
  /** room -> lock timestamps that have bets and are not settled */
  private pendingRounds = new Map<string, { room: number; lock: number; period: number }>();
  private busy = false;
  private swept = false;

  /** Fights already recorded for the season, or that never will be. */
  private recorded = new Set<string>();
  private closeCheckedAt = 0;

  /** `isHouse` spares a transaction: a fight between two house bots never scores. */
  constructor(
    readonly kp: Keypair,
    private isHouse: (address: string) => boolean = () => false,
  ) {
    this.agon = new Agon(kp.publicKey());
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
      try {
        await this.scanRoomEvents();
        await this.clashes();
        await this.rounds();
        await this.royales();
        await this.season();
      } catch (e) {
        console.error("[keeper] tick failed:", (e as Error).message);
      } finally {
        this.busy = false;
      }
    };
    void tick();
    return setInterval(tick, fastMs);
  }

  private now() {
    return Math.floor(Date.now() / 1000);
  }

  /** The newest clashes; once per start every clash, in case fights ended while no keeper was running. */
  private async listClashes() {
    const list = await this.agon.clash.list(0n, 25);
    if (this.swept) return list;
    for (let i = 0; i < 40 && list.length && BigInt(list[list.length - 1].id) > 1n; i++) {
      const page = await this.agon.clash.list(BigInt(list[list.length - 1].id), 25);
      if (!page.length) break;
      list.push(...page);
    }
    this.swept = true;
    return list;
  }

  private async clashes() {
    for (const c of await this.listClashes()) {
      // Nobody took the corner before the bell: from then on the contract lets anyone send the stake back.
      if (statusOf(c.status) === "Open" && this.now() >= Number(c.start_ts) + REFLECTOR_LAG) {
        await this.try(`refund clash #${c.id}, nobody joined`, async () => this.send(this.agon.clash.h, await this.agon.clash.cancel(c.id)));
        continue;
      }
      if (statusOf(c.status) !== "Matched") continue;
      const end = Number(c.start_ts) + 300 * c.rounds;
      if (this.now() < end + REFLECTOR_LAG) continue;
      await this.try(`settle clash #${c.id}`, async () => this.send(this.agon.clash.h, await this.agon.clash.settle(c.id)));
    }
  }

  /** Finds rounds with bets from the rooms contract's `bet` events. */
  private async scanRoomEvents() {
    const latest = (await this.server.getLatestLedger()).sequence;
    if (!this.cursorLedger) this.cursorLedger = Math.max(1, latest - 2_000);
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await this.server.getEvents(
        cursor
          ? { cursor, filters: [{ type: "contract", contractIds: [DEPLOYMENT.rooms] }], limit: 200 }
          : { startLedger: this.cursorLedger, filters: [{ type: "contract", contractIds: [DEPLOYMENT.rooms] }], limit: 200 },
      );
      for (const ev of res.events) {
        const topics = ev.topic.map((t: xdr.ScVal) => scValToNative(t));
        if (topics[0] === "room" && topics[1] === "bet") {
          const room = Number(topics[2]);
          const lock = Number(topics[3]);
          const key = `${room}:${lock}`;
          if (!this.pendingRounds.has(key)) {
            const r = await this.agon.rooms.room(room);
            this.pendingRounds.set(key, { room, lock, period: Number(r.period) });
          }
        }
      }
      if (res.events.length < 200) break;
      cursor = res.cursor;
    }
    this.cursorLedger = latest;
  }

  private async rounds() {
    for (const [key, r] of this.pendingRounds) {
      if (this.now() < r.lock + r.period + REFLECTOR_LAG) continue;
      const round = await this.agon.rooms.round(r.room, r.lock);
      if (statusOf(round.status) !== "Open") {
        this.pendingRounds.delete(key);
        continue;
      }
      const ok = await this.try(`settle room ${r.room} round ${r.lock}`, async () =>
        this.send(this.agon.rooms.h, await this.agon.rooms.settle(r.room, r.lock)),
      );
      if (ok) this.pendingRounds.delete(key);
    }
  }

  private async royales() {
    const list = await this.agon.royale.list(0n, 20);
    for (const r of list) {
      const st = statusOf(r.status);
      if (st === "Open" && this.now() >= Number(r.start_ts) + 8) await this.startRoyale(r);
      if (st === "Live" && this.now() >= Number(r.start_ts) + 300 * (r.round + 1) + REFLECTOR_LAG) {
        await this.try(`advance royale #${r.id} round ${r.round + 1}`, async () =>
          this.send(this.agon.royale.h, await this.agon.royale.advance(r.id)),
        );
      }
    }
  }

  /** Puts finished fights on the season leaderboard, and closes a season once it can pay out. */
  private async season() {
    const api = this.agon.season;
    const clashes = (await this.agon.clash.list(0n, 25)).filter(
      (c) => ["Settled", "Refunded"].includes(statusOf(c.status)) && c.joiner && !(this.isHouse(c.creator) && this.isHouse(c.joiner)) && !this.recorded.has(`c${c.id}`),
    );
    const royales = (await this.agon.royale.list(0n, 20)).filter((r) => statusOf(r.status) === "Finished" && !this.recorded.has(`r${r.id}`));
    const [cs, rs] = await Promise.all([
      clashes.length ? api.recorded(false, clashes.map((c) => c.id)) : [],
      royales.length ? api.recorded(true, royales.map((r) => r.id)) : [],
    ]);
    for (const [i, c] of clashes.entries()) await this.record(`c${c.id}`, cs[i], `record clash #${c.id} for the season`, () => api.recordClash(c.id));
    for (const [i, r] of royales.entries()) await this.record(`r${r.id}`, rs[i], `record royale #${r.id} for the season`, () => api.recordRoyale(r.id));

    if (Date.now() - this.closeCheckedAt < 5 * 60_000) return;
    this.closeCheckedAt = Date.now();
    const last = (await api.season()) - 1n;
    const s = await api.summary(last);
    if (s.closed_at !== 0n || BigInt(this.now()) < s.closes_at) return;
    if (s.pot === 0n && (await api.board(last)).length === 0) return;
    await this.try(`close season ${last} and pay its prizes`, async () => this.send(api.h, await api.close(last)));
  }

  private async record(key: string, done: boolean, action: string, build: () => Promise<Tx>) {
    this.recorded.add(key);
    if (done) return;
    await this.try(action, async () => {
      try {
        return await this.send(this.agon.season.h, await build());
      } catch (e) {
        if (!isFinal(e)) setTimeout(() => this.recorded.delete(key), 10 * 60_000).unref();
        throw e;
      }
    });
  }

  private async startRoyale(r: Royale) {
    let sig: Uint8Array | undefined;
    if (r.entries.length >= 2) {
      const d = await fetchRound(Number(r.draw_round));
      sig = uncompressG1(d.signature);
    }
    await this.try(`start royale #${r.id} (drand round ${r.draw_round})`, async () =>
      this.send(this.agon.royale.h, await this.agon.royale.start(r.id, sig)),
    );
  }

  private send(h: Handle, tx: Tx) {
    return sendWithKeypair(h, tx, this.kp, KEEPER_CAP);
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
