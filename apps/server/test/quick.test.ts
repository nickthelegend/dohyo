import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { AgonError, LOST_RACE, QUICK_COINS, fromWire, numberAt, roundAt, statusOf, type QuickBout, type QuickStatus } from "@dohyo/sdk";
import { HOUSE_MAX_STAKE, House, quickCoin, wantsQuick } from "../src/house.ts";
import { QuickBouts, nameOf, type Chain, type Name } from "../src/quick.ts";

/** 2026-12-24 15:34 UTC. */
const T = 1_798_126_440;
const bout = (a: string, over: Partial<QuickBout> = {}): QuickBout => ({
  a, n: 1, a_coin: "BTC", stake: 10_000_000n, status: { tag: "Open" }, opened_at: BigInt(T), joined_at: 0n, day_end: 0n, draw_round: 0n, number: new Uint8Array(32),
  start_ts: 0n, rise: false, a_start: 0n, a_end: 0n, b_start: 0n, b_end: 0n, a_score: 0n, b_score: 0n, over_at: 0n, owed: [], ...over,
});
const matched = (a: string, at = T): QuickBout => bout(a, { status: { tag: "Matched" }, b: "BOT", b_coin: "ETH", joined_at: BigInt(at), draw_round: BigInt(roundAt(at) + 4) });

/** A stand-in for testnet and drand that keeps the contract's rules about time. The real ones are in test/testnet. */
function world() {
  const w = {
    now: T * 1000,
    bouts: new Map<string, QuickBout>(),
    events: [] as (Name & { over: boolean })[],
    drand: true,
    /** What `finish` throws, once each. */
    trouble: [] as Error[],
    reads: 0,
    finished: [] as { name: string; signed: boolean }[],
    brought: [] as number[],
    put(b: QuickBout) {
      w.bouts.set(nameOf(b), b);
      w.events.push({ a: b.a, n: b.n, over: !["Open", "Matched"].includes(statusOf(b.status)) });
    },
  };
  const chain: Chain = {
    since: async (cursor) => ({ touched: w.events.slice(Number(cursor ?? 0)), cursor: String(w.events.length) }),
    get: async (b) => (w.reads++, w.bouts.get(nameOf(b))!),
    signature: async (round) => {
      if (!w.drand || w.now < 1000 * numberAt({ draw_round: BigInt(round) })) throw new Error("no such round yet");
      return new Uint8Array(96);
    },
    finish: async (b, signature) => {
      const e = w.trouble.shift();
      if (e) throw e;
      w.finished.push({ name: nameOf(b), signed: !!signature });
      const done = { ...w.bouts.get(nameOf(b))!, status: { tag: (signature ? "Won" : "NoNumber") as QuickStatus }, over_at: BigInt(Math.floor(w.now / 1000)) };
      w.put(done);
      return { hash: "f".repeat(64), bout: done };
    },
    bring: async (round) => (w.brought.push(round), "b".repeat(64)),
  };
  return { w, chain };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("quick bouts on this server", () => {
  it("shows what is open, running and over, each in one list, newest first", async () => {
    const { w, chain } = world();
    w.put(bout("A", { opened_at: BigInt(T - 60) }));
    w.put(bout("B"));
    w.put(matched("C"));
    w.put(bout("D", { status: { tag: "Even" }, over_at: BigInt(T) }));
    w.put(bout("E", { status: { tag: "TakenBack" }, over_at: BigInt(T) }));
    const q = new QuickBouts(chain, { now: () => w.now });
    expect(q.list().ready).toBe(false);
    await q.follow();
    const l = q.list();
    expect([l.ready, l.open.map((b) => b.a), l.running.map((b) => b.a), l.over.map((b) => b.a)]).toEqual([true, ["B", "A"], ["C"], ["D"]]);
    // It survives JSON, and comes back as the SDK's record.
    expect(fromWire(JSON.parse(JSON.stringify(l.open[1])))).toEqual({ ...w.bouts.get("A:1"), status: "Open" });
  });

  it("reads each bout once, and of a week of finished ones only the last thirty", async () => {
    const { w, chain } = world();
    for (let i = 0; i < 80; i++) {
      const b = matched(`P${i}`);
      w.put(b);
      w.put({ ...b, status: { tag: "Won" }, over_at: BigInt(T + i) });
    }
    w.put(bout("OPEN"));
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    expect(w.reads).toBe(31);
    expect([q.list().over.length, q.list().over[0].a, q.list().open.length]).toEqual([30, "P79", 1]);
    await q.follow();
    expect(w.reads).toBe(31);
  });

  it("asks for the same events again if a read fails", async () => {
    const { w, chain } = world();
    w.put(bout("A"));
    const get = vi.spyOn(chain, "get").mockRejectedValueOnce(new Error("testnet is busy"));
    const q = new QuickBouts(chain, { now: () => w.now });
    await expect(q.follow()).rejects.toThrow("testnet is busy");
    await q.follow();
    expect([get.mock.calls.length, q.list().open.length]).toEqual([2, 1]);
  });

  it("finishes a bout as soon as its number is out, and not before", async () => {
    const { w, chain } = world();
    const b = matched("A");
    w.put(b);
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    w.now = numberAt(b) * 1000;
    q.finishDue();
    await settle();
    expect(w.finished).toEqual([]);
    w.now += 500;
    q.finishDue();
    q.finishDue(); // the first one is still on its way
    await settle();
    expect(w.finished).toEqual([{ name: "A:1", signed: true }]);
    expect(q.list().over[0]).toMatchObject({ a: "A", status: "Won" });
    expect(q.log[0]).toMatchObject({ what: "ended: Won", seconds: expect.any(Number) });
    q.finishDue();
    await settle();
    expect(w.finished.length).toBe(1);
  });

  it("tries again later each time, and doesn't hold up another bout", async () => {
    const { w, chain } = world();
    w.put(matched("A"));
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    w.trouble = Array.from({ length: 3 }, () => new Error("testnet is busy"));
    const at: number[] = [];
    w.now += 13_000;
    for (let i = 0; i < 40 && !w.finished.length; i++) {
      const left = w.trouble.length;
      q.finishDue();
      await settle();
      if (w.trouble.length < left || w.finished.length) at.push(w.now / 1000 - T);
      w.now += 1_000;
    }
    expect(at).toEqual([13, 15, 19, 27]);
  });

  it("asks for a late price at least every two minutes, so one that comes in the last minutes is still paid", async () => {
    const { w, chain } = world();
    w.put(matched("A"));
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    const asked: number[] = [];
    const comes = w.now + 3_500_000;
    const { finish } = chain;
    chain.finish = async (...x) => {
      asked.push(w.now);
      if (w.now < comes) throw new AgonError("PricePending", 11, "PricePending");
      return finish(...x);
    };
    for (; !w.finished.length && w.now < T * 1000 + 3_700_000; w.now += 1_000) {
      const n = asked.length;
      q.finishDue();
      await Promise.resolve();
      if (w.now % 10_000 === 0 || asked.length > n) await settle();
    }
    expect(Math.max(...asked.slice(1).map((t, i) => t - asked[i]!))).toBeLessThanOrEqual(121_000);
    expect(asked.at(-1)! - comes).toBeLessThanOrEqual(121_000);
    expect(w.finished).toEqual([{ name: "A:1", signed: true }]);
  });

  it("puts the number on the beacon once when a price is late, so that a loser who calls first can't get the stake back", async () => {
    const { w, chain } = world();
    const b = matched("A");
    w.put(b);
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    const bring = vi.spyOn(chain, "bring").mockRejectedValueOnce(new Error("testnet is busy"));
    const late = () => new AgonError("PricePending", 11, "PricePending");
    w.trouble = [new Error("testnet is busy"), late(), late(), late(), late()];
    w.now += 13_000;
    for (let i = 0; i < 100; i++, w.now += 1_000) {
      q.finishDue();
      await settle();
    }
    // Another trouble brings nothing. The first late price tries and fails, the second one does it, the rest needn't.
    expect([bring.mock.calls.length, w.brought]).toEqual([2, [Number(b.draw_round)]]);
    expect(q.log.filter((l) => l.what.includes("its number is on the beacon")).length).toBe(1);
    expect(w.finished).toEqual([{ name: "A:1", signed: true }]);
  });

  it("asks drand again every three seconds when it is late, however long that takes", async () => {
    const { w, chain } = world();
    w.put(matched("A"));
    w.drand = false;
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    const asked = vi.spyOn(chain, "signature");
    w.now += 13_000;
    for (let i = 0; i < 600; i++, w.now += 1_000) {
      if (i === 590) w.drand = true;
      q.finishDue();
      await settle();
    }
    expect(asked.mock.calls.length).toBe(198);
    expect(w.finished).toEqual([{ name: "A:1", signed: true }]);
    // Once is enough in the log.
    expect(q.log.filter((l) => l.what.includes("drand")).length).toBe(1);
  });

  it("without drand it waits for an hour, and then gives both stakes back", async () => {
    const { w, chain } = world();
    w.put(matched("A"));
    w.drand = false;
    const q = new QuickBouts(chain, { now: () => w.now });
    await q.follow();
    w.now = (T + 3_599) * 1000;
    q.finishDue();
    await settle();
    expect(w.finished).toEqual([]);
    w.now += 600_000;
    q.finishDue();
    await settle();
    expect(w.finished).toEqual([{ name: "A:1", signed: false }]);
  });

  it("sees a payment that somebody else was quicker with", async () => {
    for (const e of [new AgonError(`${LOST_RACE} (FAILED abc)`), new AgonError("AlreadyOver", 9, "AlreadyOver")]) {
      const { w, chain } = world();
      w.put(matched("A"));
      const q = new QuickBouts(chain, { now: () => w.now });
      await q.follow();
      w.bouts.set("A:1", { ...w.bouts.get("A:1")!, status: { tag: "Won" }, over_at: BigInt(T + 13) });
      w.trouble = [e];
      w.now += 13_000;
      q.finishDue();
      await settle();
      await settle();
      expect([q.list().running.length, q.list().over.length, w.finished.length]).toEqual([0, 1, 0]);
    }
  });

  it("offers a bot each open bout until one has joined", async () => {
    const { w, chain } = world();
    w.put(bout("A"));
    const asked: string[] = [];
    const q = new QuickBouts(chain, {
      now: () => w.now,
      answer: (b, joined) => {
        asked.push(nameOf(b));
        if (asked.length < 2) return;
        w.bouts.set("A:1", matched("A"));
        joined();
      },
    });
    await q.follow();
    await q.follow();
    await settle();
    await q.follow();
    expect([asked, q.list().running.length]).toEqual([["A:1", "A:1"], 1]);
  });
});

describe("which quick bouts a bot takes", () => {
  const bots = new Set(["BOT"]);
  it("an open one of a player, up to fifty XLM", () => {
    expect(wantsQuick(bout("A", { stake: HOUSE_MAX_STAKE }), bots, false)).toBe(true);
    expect(wantsQuick(bout("A", { stake: HOUSE_MAX_STAKE + 1n }), bots, false)).toBe(false);
    expect(wantsQuick(bout("BOT"), bots, false)).toBe(false);
    expect(wantsQuick(matched("A"), bots, false)).toBe(false);
  });
  it("not one that is kept for a friend, or that was opened somewhere else", () => {
    expect(wantsQuick(bout("A"), bots, true)).toBe(false);
    const key = () => Keypair.random();
    const house = new House({ TALOS: key(), MILON: key(), ATALANTA: key() });
    expect(house.waits("quick", "A:1", "A")).toBe(true);
    house.meet("A");
    expect(house.waits("quick", "A:1", "A")).toBe(false);
    expect(house.hold("quick", "A:1", "1.2.3.4")).toBe(true);
    expect([house.waits("quick", "A:1", "A"), house.waits("quick", "A:2", "A")]).toEqual([true, false]);
  });
  it("with every coin but the opener's", () => {
    for (const theirs of QUICK_COINS) {
      const got = new Set(Array.from({ length: QUICK_COINS.length - 1 }, (_, i) => quickCoin(theirs, () => i)));
      expect([got.size, got.has(theirs)]).toEqual([QUICK_COINS.length - 1, false]);
    }
  });
});
