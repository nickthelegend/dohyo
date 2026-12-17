/**
 * Keeper: calls the permissionless settle / start / advance entry points
 * when their oracle boundary has passed. It has no special rights; anyone can
 * make these calls, and the result depends only on Reflector and drand data.
 */
import { Keypair, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  Agon, DEPLOYMENT, TESTNET, fetchRound, sendWithKeypair, statusOf, uncompressG1, AgonError, type Royale,
} from "@agon/sdk";

export interface KeeperLog {
  at: string;
  action: string;
  hash?: string;
  note?: string;
}

const REFLECTOR_LAG = 20; // seconds after a boundary before the price is usually published

export class Keeper {
  readonly agon: Agon;
  readonly log: KeeperLog[] = [];
  private server = new rpc.Server(TESTNET.rpcUrl);
  private cursorLedger = 0;
  /** room -> lock timestamps that have bets and are not settled */
  private pendingRounds = new Map<string, { room: number; lock: number; period: number }>();
  private busy = false;

  constructor(readonly kp: Keypair) {
    this.agon = new Agon(kp.publicKey());
  }

  private note(action: string, hash?: string, note?: string) {
    const e = { at: new Date().toISOString(), action, hash, note };
    this.log.unshift(e);
    this.log.length = Math.min(this.log.length, 200);
    console.log(`[keeper] ${action}${hash ? " " + hash : ""}${note ? " (" + note + ")" : ""}`);
  }

  start(intervalMs = 15_000) {
    const tick = async () => {
      if (this.busy) return;
      this.busy = true;
      try {
        await this.scanRoomEvents();
        await this.clashes();
        await this.rounds();
        await this.royales();
      } catch (e) {
        console.error("[keeper] tick failed:", (e as Error).message);
      } finally {
        this.busy = false;
      }
    };
    void tick();
    return setInterval(tick, intervalMs);
  }

  private now() {
    return Math.floor(Date.now() / 1000);
  }

  private async clashes() {
    const list = await this.agon.clash.list(0n, 25);
    for (const c of list) {
      if (statusOf(c.status) !== "Matched") continue;
      const end = Number(c.start_ts) + 300 * c.rounds;
      if (this.now() < end + REFLECTOR_LAG) continue;
      await this.try(`settle clash #${c.id}`, async () => sendWithKeypair(this.agon.clash.h, await this.agon.clash.settle(c.id), this.kp));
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
        sendWithKeypair(this.agon.rooms.h, await this.agon.rooms.settle(r.room, r.lock), this.kp),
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
          sendWithKeypair(this.agon.royale.h, await this.agon.royale.advance(r.id), this.kp),
        );
      }
    }
  }

  private async startRoyale(r: Royale) {
    let sig: Uint8Array | undefined;
    if (r.entries.length >= 2) {
      const d = await fetchRound(Number(r.draw_round));
      sig = uncompressG1(d.signature);
    }
    await this.try(`start royale #${r.id} (drand round ${r.draw_round})`, async () =>
      sendWithKeypair(this.agon.royale.h, await this.agon.royale.start(r.id, sig), this.kp),
    );
  }

  private async try(action: string, fn: () => Promise<{ hash: string }>): Promise<boolean> {
    try {
      const s = await fn();
      this.note(action, s.hash);
      return true;
    } catch (e) {
      const msg = e instanceof AgonError ? e.message : (e as Error).message;
      if (/OraclePending|TooEarly|DrawPending/.test(msg)) return false;
      this.note(action, undefined, `failed: ${msg.slice(0, 160)}`);
      return false;
    }
  }
}
