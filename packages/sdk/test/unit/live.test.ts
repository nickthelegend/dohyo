import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import {
  DEPLOYMENT, LIVE, LIVE_COINS, LIVE_ERRORS, LIVE_EXCHANGES, TICKS_EVERY, bytesToHex, hasLive, liveFromWire, liveToWire, moveOf, priceIn, raceAt, scoresOf, seenIn,
  signReport, tickFromWire, tickIsSigned, tickMessage, tickToWire, type LiveBout, type Shown, type Tick,
} from "../../src/index.js";

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");
const rust = read("contracts/live/src/lib.rs");
const fixture = JSON.parse(read("contracts/fixtures/live-tick.json")) as { contract: string; at: number; prices: Record<string, string>; message: string; empty: string };

/** Keys that exist only in this test. */
const keys = [1, 2, 3].map((n) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)));
const who = LIVE_EXCHANGES.map((name, i) => ({ name, key: keys[i].rawPublicKey() }));
const usd = (n: number) => BigInt(Math.round(n * 1e6)) * 10n ** 8n;
const tick = (at: number, shown: Shown[]): Tick => ({ at, reports: shown.map((s, i) => signReport(fixture.contract, keys[i], i, at, s)) });

test("the Live bout's errors and numbers are the contract's", () => {
  const body = /pub enum Error \{([\s\S]*?)\n\}/.exec(rust)![1];
  const codes = [...body.matchAll(/^\s+(\w+) = (\d+),/gm)].map((m) => Number(m[2]));
  expect(codes).toEqual(Object.keys(LIVE_ERRORS).map(Number));
  const numbers = Object.fromEntries([...rust.matchAll(/pub const (\w+): u64 = ([\d_]+);/g)].map((m) => [m[1], Number(m[2].replaceAll("_", ""))]));
  expect(numbers).toEqual({ TICK: LIVE.tick, LEAD: LIVE.lead, LENGTH: LIVE.length, AHEAD: LIVE.ahead, ALL_THREE: LIVE.allThree, TOO_LATE: LIVE.tooLate });
  // Every second that a race can begin or end at is signed.
  expect(LIVE.tick % TICKS_EVERY).toBe(0);
});

test("a reporter signs the bytes that the contract checks, in whatever order the prices come", () => {
  const prices = Object.fromEntries(Object.entries(fixture.prices).map(([c, p]) => [c, BigInt(p)]));
  const backwards = Object.fromEntries(Object.entries(prices).reverse());
  for (const p of [prices, backwards]) expect(bytesToHex(tickMessage(fixture.contract, fixture.at, p))).toBe(fixture.message);
  expect(bytesToHex(tickMessage(fixture.contract, fixture.at, {}))).toBe(fixture.empty);
});

test("a signature counts for its reporter, its contract, its second and its prices only", () => {
  const t = tick(1000, [{ BTC: usd(90_000) }, { BTC: usd(90_010) }, {}]);
  const ok = (x: Tick, c = fixture.contract) => tickIsSigned(c, who, x);
  const change = (r: Partial<Tick["reports"][number]>) => ({ ...t, reports: [{ ...t.reports[0], ...r }, ...t.reports.slice(1)] });
  expect(ok(t)).toBe(true);
  expect(ok(tickFromWire(JSON.parse(JSON.stringify(tickToWire(t)))))).toBe(true);
  expect(ok({ ...t, at: 1002 })).toBe(false);
  expect(ok(change({ prices: { BTC: usd(90_001) } }))).toBe(false);
  expect(ok(change({ by: 1 }))).toBe(false);
  expect(ok(change({ by: 7 }))).toBe(false);
  expect(ok(t, DEPLOYMENT.squads)).toBe(false);
});

test("a coin's move is the middle one of three exchanges, each against itself", () => {
  // The second exchange is 1% dearer all the time: that moves nothing.
  const first = tick(0, [{ BTC: usd(100), ETH: usd(10) }, { BTC: usd(101), ETH: usd(10.1) }, { BTC: usd(100), ETH: usd(10) }]);
  const last = tick(60, [{ BTC: usd(101), ETH: usd(10) }, { BTC: usd(103.02), ETH: usd(10.1) }, { BTC: usd(150), ETH: usd(9) }]);
  expect(raceAt(first, last, "BTC", "ETH")).toEqual({ a: 20_000_000n, b: 0n });
  expect(moveOf(first, last, "BTC")).toBe(20_000_000n);
  expect(seenIn(first, last, "BTC", "ETH").map((s) => s.name)).toEqual(["KRAKEN", "OKX", "GATE"]);
});

test("with a price missing it is halfway between the other two, and with two missing there is no score", () => {
  const first = tick(0, [{ BTC: usd(100), ETH: usd(10) }, { BTC: usd(100), ETH: usd(10) }, { BTC: usd(100) }]);
  const last = tick(60, [{ BTC: usd(101), ETH: usd(10) }, { BTC: usd(103), ETH: usd(10) }, { BTC: usd(200), ETH: usd(10) }]);
  expect(raceAt(first, last, "BTC", "ETH")).toEqual({ a: 20_000_000n, b: 0n });
  const dark = tick(60, [{ BTC: usd(101), ETH: usd(10) }, {}, {}]);
  expect(raceAt(first, dark, "BTC", "ETH")).toBeNull();
  expect(scoresOf([])).toBeNull();
  // A price of zero or beyond the contract's bounds is none.
  expect(raceAt(first, tick(60, [{ BTC: 0n, ETH: 1n }, { BTC: 10n ** 24n, ETH: 1n }, {}]), "BTC", "ETH")).toBeNull();
});

test("the price that is shown is the middle of what the exchanges have, and none with one of them", () => {
  expect(priceIn(tick(0, [{ XLM: usd(0.41) }, { XLM: usd(0.43) }, { XLM: usd(0.42) }]), "XLM")).toBeCloseTo(0.42, 9);
  expect(priceIn(tick(0, [{ XLM: usd(0.41) }, { XLM: usd(0.43) }, {}]), "XLM")).toBeCloseTo(0.42, 9);
  expect(priceIn(tick(0, [{ XLM: usd(0.41) }, {}, {}]), "XLM")).toBeNull();
});

test("a bout comes back from JSON as it was", () => {
  const b: LiveBout = {
    a: "A", n: 3, a_coin: "BTC", b: "B", b_coin: "SOL", stake: 10_000_000n, status: "Won", opened_at: 1n, joined_at: 2n, start_ts: 14n, end_ts: 74n,
    seen: [{ name: "OKX", a_start: 9_000_000_000_000_000_000n, a_end: 2n, b_start: 3n, b_end: 4n }], a_score: -5n, b_score: 7n, winner: "B", over_at: 80n, owed: [],
  };
  expect(liveFromWire(JSON.parse(JSON.stringify(liveToWire({ ...b, status: { tag: "Won" } }))))).toEqual(b);
});

test("the contract on testnet was made with these coins and exchanges", () => {
  const made = (JSON.parse(read("deployments/testnet.json")) as { live?: { contract: string; coins: string[]; reporters: Record<string, string> } }).live;
  expect(hasLive()).toBe(!!made);
  expect(DEPLOYMENT.live).toBe(made?.contract);
  if (!made) return;
  expect(made.coins).toEqual([...LIVE_COINS]);
  expect(Object.keys(made.reporters)).toEqual([...LIVE_EXCHANGES]);
});
