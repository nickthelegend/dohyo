import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { AgonError, DEPLOYMENT, LIVE, LIVE_COINS, LIVE_EXCHANGES, LOST_RACE, liveFromWire, signReport, statusOf, tickIsSigned, type LiveBout, type Shown, type Tick } from "@dohyo/sdk";
import { HOUSE_MAX_STAKE, House, rivalCoin, wantsLive } from "../src/house.ts";
import { LiveBouts, liveCall, nameOf, type Chain, type Name } from "../src/live.ts";
import { VENUES, Watch, middle, units } from "../src/prices.ts";
import { TickBook, copyTicks, makeReporterKeys, publicReporters, readReporterKeys, report, sameReporters } from "../src/ticks.ts";

/** An even second, as the reporters sign them. */
const T = 1_798_800_000;
const settle = () => new Promise((r) => setTimeout(r, 0));
const folders: string[] = [];
const folder = () => (folders.push(mkdtempSync(join(tmpdir(), "dohyo-live-"))), folders.at(-1)!);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const f of folders.splice(0)) rmSync(f, { recursive: true });
});
const keys = Object.fromEntries(LIVE_EXCHANGES.map((n, i) => [n, Keypair.fromRawEd25519Seed(Buffer.alloc(32, i + 1))])) as ReturnType<typeof makeReporterKeys>;
const C = DEPLOYMENT.live!;
const usd = (n: number) => units(n.toFixed(6))!;
const tick = (at: number, shown: Shown[] = [{}, {}, {}]): Tick => ({ at, reports: shown.map((s, i) => signReport(C, keys[LIVE_EXCHANGES[i]], i, at, s)) });
const all = (s: Shown) => [s, s, s];

describe("what an exchange shows", () => {
  const at = (w: Watch, m: object | string) => w.hear(typeof m === "string" ? m : JSON.stringify(m));
  // One message of each exchange as it really came, on January 1.
  const real = {
    KRAKEN: { channel: "ticker", type: "update", data: [{ symbol: "XLM/USD", bid: 0.107569, bid_qty: 1, ask: 0.107589, ask_qty: 2, last: 0.1 }] },
    OKX: { arg: { channel: "bbo-tbt", instId: "XLM-USDT" }, data: [{ asks: [["0.10772", "1", "0", "1"]], bids: [["0.1077", "1", "0", "1"]], ts: "1798823006000", seqId: 1 }] },
    GATE: { time: 1798823006, channel: "spot.book_ticker", event: "update", result: { t: 1, u: 1, s: "XLM_USDT", b: "0.1077", B: "1", a: "0.10772", A: "2" } },
  } as const;
  it("is the middle between its best bid and ask, with 14 decimals and nothing rounded", () => {
    const got = LIVE_EXCHANGES.map((name) => {
      const w = new Watch(name, () => T * 1000);
      at(w, real[name]);
      return w.shown();
    });
    expect(got).toEqual([{ XLM: 10_757_900_000_000n }, { XLM: 10_771_000_000_000n }, { XLM: 10_771_000_000_000n }]);
    expect(units("0.00000000000001")).toBe(1n);
    expect(units(98_765.4321)).toBe(9_876_543_210_000_000_000n);
    expect(units(0.0000001)).toBe(10_000_000n);
  });
  it("is nothing for a broken, empty, crossed or much too wide market", () => {
    for (const [b, a] of [["", "1"], [undefined, "1"], ["0", "1"], ["-1", "1"], ["1", "0.9"], ["1", "1.006"], [NaN, 1], ["1e3", "1e3"]]) expect(middle(b, a)).toBeNull();
    expect(middle("1", "1.004")).toBe(units("1.002"));
  });
  it("is nothing once the line is silent or that coin hasn't moved for two minutes", () => {
    let now = T * 1000;
    const w = new Watch("OKX", () => now);
    at(w, real.OKX);
    now += 6_900;
    expect(w.shown()).toEqual({ XLM: 10_771_000_000_000n });
    now += 200;
    expect(w.shown()).toEqual({});
    // It answers that it is still there: then the last price is the price.
    at(w, "pong");
    expect(w.shown()).toEqual({ XLM: 10_771_000_000_000n });
    for (let i = 0; i < 20; i++) (now += 6_000), at(w, "pong");
    expect(w.shown()).toEqual({});
  });
  it("asks every exchange for every coin, and hears a refusal", () => {
    for (const name of LIVE_EXCHANGES) for (const c of LIVE_COINS) expect(JSON.stringify(VENUES[name].ask)).toMatch(new RegExp(`"${c}[/_-]USDT?"`));
    const no = { KRAKEN: { method: "subscribe", success: false, error: "no such pair" }, OKX: { event: "error", msg: "no such pair" }, GATE: { event: "subscribe", error: { message: "no such pair" } } };
    for (const name of LIVE_EXCHANGES) expect(() => at(new Watch(name), no[name])).toThrow("no such pair");
  });
});

describe("the reporters", () => {
  it("have keys that only their owner can read, made once, and nothing of them is in an error", () => {
    const file = join(folder(), "deep", "reporters.json");
    expect(readReporterKeys(file)).toBeNull();
    const made = makeReporterKeys(file);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(sameReporters(publicReporters(makeReporterKeys(file)), publicReporters(made))).toBe(true);
    expect(sameReporters(publicReporters(keys), publicReporters(made))).toBe(false);
    const secret = made.OKX.secret();
    const broken = join(folder(), "broken.json");
    writeFileSync(broken, JSON.stringify({ KRAKEN: secret, OKX: "broken" }));
    expect(() => readReporterKeys(broken)).toThrow(/three usable reporter keys/);
    try {
      readReporterKeys(broken);
    } catch (e) {
      expect(String((e as Error).stack)).not.toContain(secret);
    }
  });
  it("sign at every second what is shown then, and all three also when one shows nothing", () => {
    vi.useFakeTimers({ now: T * 1000 - 700 });
    const shown: Shown[] = [{ BTC: usd(90_000) }, { BTC: usd(90_010) }, {}];
    const got: Tick[] = [];
    const stop = report(C, keys, LIVE_EXCHANGES.map((name, i) => ({ name, shown: () => shown[i] })), { add: (t) => void got.push(t) });
    vi.advanceTimersByTime(800);
    shown[0] = { BTC: usd(90_001) };
    vi.advanceTimersByTime(2_000);
    stop();
    vi.advanceTimersByTime(10_000);
    expect(got.map((t) => t.at)).toEqual([T, T + 1, T + 2]);
    expect(got.map((t) => t.reports.map((r) => r.prices.BTC))).toEqual([[usd(90_000), usd(90_010), undefined], [usd(90_001), usd(90_010), undefined], [usd(90_001), usd(90_010), undefined]]);
    for (const t of got) expect(tickIsSigned(C, publicReporters(keys), t)).toBe(true);
  });
  it("sign nothing for a second that they slept through", () => {
    let now = T * 1000 - 100;
    vi.useFakeTimers({ now });
    const got: Tick[] = [];
    const stop = report(C, keys, LIVE_EXCHANGES.map((name) => ({ name, shown: () => ({}) })), { add: (t) => void got.push(t) }, () => now);
    now += 5_000; // the timer fires, but the clock is far beyond it
    vi.advanceTimersByTime(100);
    stop();
    expect(got).toEqual([]);
  });
});

describe("the signed prices of the last 70 minutes", () => {
  it("are there after a restart, also if the last line was cut off, and the old ones go", () => {
    const file = join(folder(), "ticks.jsonl");
    let now = T;
    const book = new TickBook(file, () => now);
    for (let i = 0; i < 5; i++) book.add(tick(T + 2 * i, all({ BTC: usd(90_000 + i) })));
    writeFileSync(file, readFileSync(file, "utf8") + '{"at":17988');
    now = T + 8;
    const again = new TickBook(file, () => now);
    expect(again.between(T, T + 100)).toEqual(book.between(T, T + 100));
    expect(again.newest!.at).toBe(T + 8);
    again.add(tick(T + LIVE.tooLate + 604));
    // The contract takes them for an hour after the end, so they are kept longer than that.
    expect([again.get(T + 4), again.get(T + 6)?.at]).toEqual([undefined, T + 6]);
    now = T + LIVE.tooLate + 606;
    expect(new TickBook(file, () => now).between(T, T + 100).map((t) => t.at)).toEqual([T + 8]);
  });
  it("say which coins have a live price: on two exchanges, a few seconds ago at most", () => {
    let now = T;
    const book = new TickBook(undefined, () => now);
    expect(book.coins).toEqual([]);
    book.add(tick(T, [{ BTC: 1n, ETH: 1n }, { BTC: 1n }, { SOL: 1n }]));
    expect(book.coins).toEqual(["BTC"]);
    now += 9;
    expect(book.coins).toEqual([]);
  });
  it("say how far each coin went in the last minute", () => {
    const book = new TickBook(undefined, () => T + 60);
    book.add(tick(T - 2, all({ BTC: usd(1), ETH: usd(1) })));
    book.add(tick(T, all({ BTC: usd(100), ETH: usd(10) })));
    book.add(tick(T + 60, all({ BTC: usd(101), ETH: usd(9.9), SOL: usd(5) })));
    expect(book.lastMinute()).toEqual([{ coin: "BTC", move: 10_000_000n }, { coin: "ETH", move: -10_000_000n }]);
  });
  it("can be copied from the server that signs, and a changed price is refused", async () => {
    const good = tick(T, all({ BTC: usd(90_000) })), bad = tick(T + 2, all({ BTC: usd(90_000) }));
    bad.reports[1].prices = { BTC: usd(1) };
    const wire = (t: Tick) => JSON.parse(JSON.stringify(t, (_k, v) => (typeof v === "bigint" ? String(v) : v)));
    vi.stubGlobal("fetch", async () => Response.json({ ticks: [good, bad].map(wire) }));
    const book = new TickBook(undefined, () => T);
    let why: string | undefined;
    const stop = copyTicks("http://there", C, publicReporters(keys), book, (w) => (why = w));
    await vi.waitFor(() => expect(why).toMatch(/no reporter signed/));
    stop();
    expect([book.get(T)?.at, book.get(T + 2)]).toEqual([T, undefined]);
  });
});

const bout = (a: string, over: Partial<LiveBout> = {}): LiveBout => ({
  a, n: 1, a_coin: "BTC", stake: 10_000_000n, status: { tag: "Open" }, opened_at: BigInt(T), joined_at: 0n, start_ts: 0n, end_ts: 0n, seen: [], a_score: 0n, b_score: 0n, over_at: 0n, owed: [], ...over,
});
const matched = (a: string): LiveBout => bout(a, { status: { tag: "Matched" }, b: "BOT", b_coin: "ETH", joined_at: BigInt(T - 11), start_ts: BigInt(T), end_ts: BigInt(T + 60) });

/** A stand-in for testnet that keeps the contract's rules about time. The real one is in test/testnet and scripts/live-bout.ts. */
function world() {
  const w = {
    now: T * 1000,
    bouts: new Map<string, LiveBout>(),
    events: [] as (Name & { over: boolean })[],
    ticks: new Map<number, Tick>([T, T + 60].map((at) => [at, tick(at)])),
    /** What `finish` throws, once each. */
    trouble: [] as Error[],
    reads: 0,
    ended: [] as string[],
    put(b: LiveBout) {
      w.bouts.set(nameOf(b), b);
      w.events.push({ a: b.a, n: b.n, over: !["Open", "Matched"].includes(statusOf(b.status)) });
    },
  };
  const end = (b: Name, tag: "Won" | "TooLate") => {
    const done = { ...w.bouts.get(nameOf(b))!, status: { tag }, over_at: BigInt(Math.floor(w.now / 1000)) };
    w.ended.push(`${nameOf(b)} ${tag}`);
    w.put(done);
    return { hash: "f".repeat(64), bout: done };
  };
  const chain: Chain = {
    since: async (cursor) => ({ touched: w.events.slice(Number(cursor ?? 0)), cursor: String(w.events.length) }),
    get: async (b) => (w.reads++, w.bouts.get(nameOf(b))!),
    finish: async (b, first, last) => {
      const e = w.trouble.shift();
      if (e) throw e;
      const x = w.bouts.get(nameOf(b))!;
      if (w.now / 1000 + LIVE.ahead < Number(x.end_ts)) throw new AgonError("StillRacing", 10, "StillRacing");
      if (first.at !== Number(x.start_ts) || last.at !== Number(x.end_ts)) throw new AgonError("WrongTime", 11, "WrongTime");
      return end(b, "Won");
    },
    callOff: async (b) => end(b, "TooLate"),
  };
  return { w, chain, live: () => new LiveBouts(chain, w.ticks, { now: () => w.now }) };
}

describe("Live bouts on this server", () => {
  it("shows what is open, racing and over, each in one list, newest first", async () => {
    const { w, live } = world();
    w.put(bout("A", { opened_at: BigInt(T - 60) }));
    w.put(bout("B"));
    w.put(matched("C"));
    w.put(bout("D", { status: { tag: "Even" }, over_at: BigInt(T) }));
    w.put(bout("E", { status: { tag: "TakenBack" }, over_at: BigInt(T) }));
    const q = live();
    expect(q.list().ready).toBe(false);
    await q.follow();
    const l = q.list();
    expect([l.ready, l.open.map((b) => b.a), l.running.map((b) => b.a), l.over.map((b) => b.a)]).toEqual([true, ["B", "A"], ["C"], ["D"]]);
    expect(liveFromWire(JSON.parse(JSON.stringify(l.open[1])))).toEqual({ ...w.bouts.get("A:1"), status: "Open" });
  });

  it("reads each bout once, and of a week of finished ones only the last thirty", async () => {
    const { w, live } = world();
    for (let i = 0; i < 80; i++) {
      w.put(matched(`P${i}`));
      w.put({ ...matched(`P${i}`), status: { tag: "Won" }, over_at: BigInt(T + i) });
    }
    w.put(bout("OPEN"));
    const q = live();
    await q.follow();
    expect([w.reads, q.list().over.length, q.list().over[0].a, q.list().open.length]).toEqual([31, 30, "P79", 1]);
    await q.follow();
    expect(w.reads).toBe(31);
  });

  it("asks for the same events again if a read fails", async () => {
    const { w, chain, live } = world();
    w.put(bout("A"));
    const get = vi.spyOn(chain, "get").mockRejectedValueOnce(new Error("testnet is busy"));
    const q = live();
    await expect(q.follow()).rejects.toThrow("testnet is busy");
    await q.follow();
    expect([get.mock.calls.length, q.list().open.length]).toEqual([2, 1]);
  });

  it("finishes a race as soon as its last second is signed, once, and not before", async () => {
    const { w, live } = world();
    w.put(matched("A"));
    const q = live();
    await q.follow();
    w.now = (T + 60) * 1000;
    q.finishDue();
    await settle();
    expect(w.ended).toEqual([]);
    w.now += 300;
    q.finishDue();
    q.finishDue(); // the first one is still on its way
    await settle();
    expect(w.ended).toEqual(["A:1 Won"]);
    expect(q.list().over[0]).toMatchObject({ a: "A", status: "Won" });
    expect(q.log[0]).toMatchObject({ what: "ended: Won", seconds: 0 });
    q.finishDue();
    await settle();
    expect(w.ended.length).toBe(1);
  });

  it("tries again later each time, and doesn't hold up another bout", async () => {
    const { w, live } = world();
    w.put(matched("A"));
    const q = live();
    await q.follow();
    w.trouble = Array.from({ length: 3 }, () => new Error("testnet is busy"));
    w.now += 61_000;
    const at: number[] = [];
    for (let i = 0; i < 40 && w.ended.length < 2; i++, w.now += 1_000) {
      const left = w.trouble.length;
      q.finishDue();
      await settle();
      if (w.trouble.length < left || w.ended.length) at.push(w.now / 1000 - T);
      if (i === 0) w.put(matched("B")), await q.follow();
    }
    expect(at[0]).toBe(61);
    expect(w.ended).toEqual(["B:1 Won", "A:1 Won"]);
  });

  it("without the signed prices it says so, pays nobody, and after an hour both stakes go back", async () => {
    const { w, live } = world();
    w.ticks.clear();
    w.put(matched("A"));
    const q = live();
    await q.follow();
    for (w.now += 61_000; w.now < (T + 60 + LIVE.tooLate) * 1000; w.now += 20_000) {
      q.finishDue();
      await settle();
    }
    expect(w.ended).toEqual([]);
    expect(q.log[0].what).toMatch(/isn't finished yet.*no signed prices of its first and its last second/);
    w.now += 61_000;
    q.finishDue();
    await settle();
    expect(w.ended).toEqual(["A:1 TooLate"]);
  });

  it("sees a payment that somebody else was quicker with", async () => {
    for (const e of [new AgonError(`${LOST_RACE} (FAILED abc)`), new AgonError("AlreadyOver", 9, "AlreadyOver")]) {
      const { w, live } = world();
      w.put(matched("A"));
      const q = live();
      await q.follow();
      w.bouts.set("A:1", { ...w.bouts.get("A:1")!, status: { tag: "Won" }, over_at: BigInt(T + 61) });
      w.trouble = [e];
      w.now += 61_000;
      q.finishDue();
      await settle();
      await settle();
      expect([q.list().running.length, q.list().over.length, w.ended.length]).toEqual([0, 1, 0]);
    }
  });

  it("offers a bot each open bout until one has joined, and shows its pick and why from the moment it is made", async () => {
    const { w, chain } = world();
    w.put(bout("A"));
    let asked = 0;
    const why = { bot: "Iwao", coin: "ETH", move: "4000000" };
    const q = new LiveBouts(chain, w.ticks, {
      now: () => w.now,
      answer: (_b, picks, joined) => {
        if (++asked < 2) return;
        picks(why);
        expect(q.list().picks).toEqual({ "A:1": why });
        w.bouts.set("A:1", matched("A"));
        joined();
      },
    });
    await q.follow();
    expect(q.list().picks).toEqual({});
    await q.follow();
    await settle();
    await q.follow();
    expect([asked, q.list().running.length]).toEqual([2, 1]);
  });
});

describe("which Live bouts a bot takes, and with what", () => {
  const bots = new Set(["BOT"]);
  const three = () => new House({ TALOS: Keypair.random(), MILON: Keypair.random(), ATALANTA: Keypair.random() });
  const minute = [{ coin: "BTC", move: 30n }, { coin: "ETH", move: 20n }, { coin: "SOL", move: -5n }, { coin: "XLM", move: 20n }];
  it("an open one of a player, up to fifty XLM, and never one that is kept for a friend", () => {
    expect(wantsLive(bout("A", { stake: HOUSE_MAX_STAKE }), bots, false)).toBe(true);
    for (const b of [bout("A", { stake: HOUSE_MAX_STAKE + 1n }), bout("BOT"), matched("A")]) expect(wantsLive(b, bots, false)).toBe(false);
    expect(wantsLive(bout("A"), bots, true)).toBe(false);
    const house = three();
    expect(house.waits("live", "A:1", "A")).toBe(true);
    house.meet("A");
    expect(house.waits("live", "A:1", "A")).toBe(false);
    expect(house.hold("live", "A:1", "1.2.3.4")).toBe(true);
    expect([house.waits("live", "A:1", "A"), house.waits("live", "A:2", "A"), house.waits("quick", "A:1", "A")]).toEqual([true, false, false]);
  });
  it("with the coin that rose most in the last minute, but never yours", () => {
    expect(rivalCoin("SOL", minute)).toEqual(minute[0]);
    expect(rivalCoin("BTC", minute)).toEqual(minute[1]);
    expect(rivalCoin("BTC", [minute[0]])).toBeNull();
    // Everything fell: then the one that fell least.
    expect(rivalCoin("BTC", [{ coin: "ETH", move: -9n }, { coin: "SOL", move: -5n }])!.coin).toBe("SOL");
  });
  it("taking turns without any random number, and not at all without live prices", () => {
    const house = three();
    house.ready = true;
    const sent: string[] = [];
    for (const b of house.bots) Object.assign(b, { send: async () => (sent.push(b.name), { hash: "f" }) });
    const draw = vi.spyOn(Math, "random");
    for (const n of [1, 2, 3, 4]) {
      house.meet("A");
      house.live(bout("A", { n }), minute, () => undefined, () => undefined);
    }
    house.live(bout("A", { n: 5 }), [], () => undefined, () => undefined);
    expect(sent).toEqual(["Iwao", "Kashi", "Sugi", "Iwao"]);
    expect(draw).not.toHaveBeenCalled();
  });
});

it("knows a call to the Live contract and the coin in it", () => {
  const a = Keypair.random().publicKey(), who = Address.fromString(a).toScVal(), sym = xdr.ScVal.scvSymbol;
  const call = (to: string, fn: string, ...args: xdr.ScVal[]) => xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(to).toScAddress(), functionName: fn, args }));
  const n = nativeToScVal(1, { type: "u32" }), stake = nativeToScVal(1n, { type: "i128" });
  expect(liveCall(call(C, "open", who, sym("BTC"), stake))).toEqual({ fn: "open", coin: "BTC" });
  expect(liveCall(call(C, "join", who, n, who, sym("SOL")).toXDR("base64"))).toEqual({ fn: "join", coin: "SOL" });
  expect(liveCall(call(C, "take_back", who))).toEqual({ fn: "take_back", coin: undefined });
  expect(liveCall(call(DEPLOYMENT.quick!, "open", who, sym("BTC"), stake))).toBeNull();
});
