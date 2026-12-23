/**
 * The party game, played from a squad's channel with the app's own client. The clock stands where coinbase.json was
 * recorded, and prices are the trades Coinbase really had in those six minutes. Whether Coinbase answers today is asked
 * in test/testnet.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PARTY, PARTY_COINS, squadChannel, type Party } from "@dohyo/sdk";
import { coinbase, decimal, units } from "../../src/social/coinbase.ts";
import { bandOf, score } from "../../src/social/party.ts";
import { ADA, BO, CY, NIA, SQUAD, World, type Someone } from "./harness.ts";

const tape = JSON.parse(readFileSync(new URL("./coinbase.json", import.meta.url), "utf8")) as { from: number; until: number; coins: Record<string, { trades: { trade_id: number; price: string; time: string }[]; candles: number[][] }> };
/** Coinbase as it was then: a page at a time, newest first. */
let down = false;
const asked: string[] = [];
const recorded = (size = 40) =>
  coinbase(async (path) => {
    asked.push(path);
    if (down) throw new Error("Coinbase answered 503");
    const [, symbol, what] = /^\/products\/(\w+)-USD\/(trades|candles)/.exec(path)!;
    const c = tape.coins[symbol];
    if (what === "candles") return c.candles;
    const after = Number(/after=(\d+)/.exec(path)?.[1] ?? Infinity);
    return c.trades.filter((t) => t.trade_id < after && Date.parse(t.time) <= Date.now()).slice(0, size);
  });
const lastTrade = (symbol: string, ms: number) => decimal(units(tape.coins[symbol].trades.find((t) => Date.parse(t.time) <= ms)!.price));

const GENERAL = squadChannel(SQUAD);
let w: World;
beforeEach(async () => {
  down = false;
  asked.length = 0;
  vi.useFakeTimers({ toFake: ["Date"], now: tape.from + 5_000 });
  w = await new World({ prices: recorded() }).start();
});
afterEach(async () => {
  await w.stop();
  vi.useRealTimers();
});
const code = (c: string) => expect.objectContaining({ code: c });
/** Lets time pass, and what it brings happen. */
async function pass(ms: number) {
  vi.setSystemTime(Date.now() + ms);
  for (let i = 0; i < 3; i++) {
    w.social.x.parties.tick();
    await w.social.x.parties.settled();
  }
}
/** With the page open. */
async function online(who: Someone) {
  const l = w.listen(who.client);
  await l.until("hello");
  return l;
}
const last = (p: Party) => p.rounds.at(-1)!;

test("three play five rounds, and the recorded price decides each one", async () => {
  const [ada, bo, cy] = [await w.enter(ADA), await w.enter(BO), await w.enter(CY)];
  const live = [await online(ada), await online(bo), await online(cy)];
  const p = await ada.client.act("party.open", { channel: GENERAL });
  expect(p).toMatchObject({ state: "lobby", host: ADA, squad: SQUAD, channel: GENERAL, of: 5, startsAt: null, players: [{ address: ADA, name: "Ada", ready: true, points: 0 }] });
  const { messages } = await bo.client.messages(GENERAL);
  expect(messages.at(-1)).toMatchObject({ by: "bot", text: "Ada opens a game of Closest.", card: { kind: "party", id: p.id, state: "lobby", winners: [] } });

  await bo.client.partyDo(p.id, { join: true });
  await cy.client.partyDo(p.id, { join: true });
  expect((await bo.client.partyDo(p.id, { ready: true })).startsAt).toBeNull(); // Cy isn't yet
  const t0 = Date.now();
  expect((await cy.client.partyDo(p.id, { ready: true })).startsAt).toBe(t0 + PARTY.countdown);
  await expect(bo.client.partyDo(p.id, { price: "1" })).rejects.toEqual(code("NOT_ALLOWED"));

  const points: Record<string, number> = { [ADA]: 0, [BO]: 0, [CY]: 0 };
  await pass(PARTY.countdown);
  const played: string[] = [];
  for (let n = 1; n <= PARTY.rounds; n++) {
    const now = last(await ada.client.party(p.id));
    expect(now).toMatchObject({ n, state: "pick", opensAt: Date.now(), locksAt: Date.now() + PARTY.pick, endsAt: Date.now() + PARTY.pick + PARTY.run, locked: [], lines: [] });
    expect(now.from).toBe(lastTrade(now.symbol, Date.now()));
    played.push(now.symbol);
    const [from, band] = [units(now.from), units(now.band)];
    // Bo draws it twice: the last line counts. Cy misses the third round.
    const lines = { [ADA]: from, [BO]: from + band / 3n, [CY]: from - band };
    await ada.client.partyDo(p.id, { price: decimal(lines[ADA]) });
    await bo.client.partyDo(p.id, { price: decimal(from - band / 2n) });
    const mine = last(await bo.client.partyDo(p.id, { price: decimal(lines[BO]) }));
    expect(mine).toMatchObject({ mine: decimal(lines[BO]), locked: [ADA, BO], lines: [] });
    // That somebody has a line is known, where it is isn't.
    expect(last(await cy.client.party(p.id)).mine).toBeUndefined();
    await expect(cy.client.partyDo(p.id, { price: decimal(from + band + 1n) })).rejects.toThrow("off the chart");
    await pass(PARTY.pick + PARTY.grace);
    if (n === 3) delete (lines as Record<string, bigint>)[CY];
    else expect(last(await cy.client.partyDo(p.id, { price: decimal(lines[CY]) })).locked).toEqual([ADA, BO, CY]); // on its way when they locked
    vi.setSystemTime(Date.now() + 1);
    await expect(ada.client.partyDo(p.id, { price: now.from })).rejects.toThrow("The lines are locked.");
    await pass(0);
    expect(last(await ada.client.party(p.id))).toMatchObject({ state: "run", lines: Object.entries(lines).map(([who, at]) => ({ who, price: decimal(at) })) });

    await pass(now.endsAt + 700 - Date.now());
    const done = last(await ada.client.party(p.id));
    const price = lastTrade(now.symbol, now.endsAt);
    const want = score(new Map(Object.entries(lines)), units(price));
    expect(done).toMatchObject({ state: "done", price, lines: want.map((l) => ({ who: l.who, price: decimal(l.price), off: decimal(l.off), points: l.points })) });
    for (const l of want) points[l.who] += l.points;
    await pass(PARTY.show);
  }
  expect(new Set(played).size).toBe(5); // five different coins
  const over = await ada.client.party(p.id);
  const best = Math.max(...Object.values(points));
  expect(over).toMatchObject({ state: "over", players: [ADA, BO, CY].map((address) => ({ address, points: points[address] })) });
  const { messages: after } = await bo.client.messages(GENERAL);
  expect(after.at(-1)!.card).toMatchObject({ state: "over", winners: Object.keys(points).filter((a) => points[a] === best) });
  await expect(ada.client.partyDo(p.id, { ready: true })).rejects.toThrow("This game is over.");

  // Nobody was sent a line before it was locked, not even their own.
  await vi.waitFor(() => expect(live[2].events.some((e) => e.type === "party" && e.party.state === "over")).toBe(true));
  for (const l of live) for (const e of l.events) if (e.type === "party") for (const r of e.party.rounds) expect([r.mine, r.state === "pick" ? r.lines : []]).toEqual([undefined, []]);
  // Another one can start in the channel.
  expect((await bo.client.act("party.open", { channel: GENERAL })).host).toBe(BO);
}, 60_000);

test("a table is for the squad, one at a time, and the host can start without whoever walked away", async () => {
  const [ada, bo, cy, nia] = [await w.enter(ADA), await w.enter(BO), await w.enter(CY), await w.enter(NIA)];
  const pages = [await online(ada), await online(bo), await online(cy)];
  await expect(nia.client.act("party.open", { channel: GENERAL })).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(ada.client.act("party.open", { channel: "room:1" })).rejects.toThrow("squad's channel");
  const { id } = await ada.client.act("party.open", { channel: GENERAL });
  await expect(bo.client.act("party.open", { channel: GENERAL })).rejects.toThrow("A game is on in this channel.");
  await expect(ada.client.act("party.open", { channel: squadChannel(SQUAD, "wars") })).rejects.toThrow("another table");
  await expect(nia.client.party(id)).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.partyDo(id, { join: true })).rejects.toEqual(code("NOT_FOUND"));
  await expect(w.visitor().party(id)).rejects.toEqual(code("NOT_FOUND"));
  await expect(w.visitor().partyDo(id, { join: true })).rejects.toEqual(code("SIGN_IN"));
  await expect(ada.client.act("message.send", { channel: GENERAL, card: { kind: "party", id } })).rejects.toEqual(code("BAD_INPUT"));

  await bo.client.partyDo(id, { join: true });
  await cy.client.partyDo(id, { join: true });
  await expect(ada.client.partyDo(id, { start: true })).rejects.toThrow("It takes 2 who are ready.");
  await bo.client.partyDo(id, { ready: true });
  await expect(bo.client.partyDo(id, { start: true })).rejects.toThrow("Whoever opened the game starts it.");
  for (const bad of [{}, { join: false }, { ready: 1 }, { join: true, ready: true }, { fly: true }]) await expect(ada.client.partyDo(id, bad as never)).rejects.toEqual(code("BAD_INPUT"));
  // Somebody who closes the page isn't ready any more.
  pages[1].stop();
  await vi.waitFor(() => expect(w.social.x.bus.here(BO)).toEqual([]));
  await pass(0);
  await pass(9_000);
  expect((await ada.client.party(id)).players[1]).toMatchObject({ address: BO, ready: true, here: true });
  await pass(1_500);
  expect((await ada.client.party(id)).players[1]).toMatchObject({ address: BO, ready: false, here: false });
  await online(bo);
  await pass(200);
  await bo.client.partyDo(id, { ready: true });

  const off = await ada.client.partyDo(id, { start: true });
  expect(off.players.map((q) => q.address)).toEqual([ADA, BO]);
  expect(off.startsAt).toBe(Date.now() + PARTY.countdown);
  await expect(cy.client.partyDo(id, { join: true })).rejects.toThrow("It is starting.");
  await pass(PARTY.countdown);
  await expect(cy.client.partyDo(id, { join: true })).rejects.toThrow("It has begun.");
  await bo.client.partyDo(id, { leave: true });
  expect(await ada.client.party(id)).toMatchObject({ state: "on", players: [{ here: true }, { address: BO, here: false }] });
  expect(await ada.client.partyDo(id, { leave: true })).toMatchObject({ state: "off", why: "Everybody left." });
}, 40_000);

test("a lobby nobody starts is cleared, and a host who leaves hands it on", async () => {
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  await online(ada);
  await online(bo);
  const { id } = await ada.client.act("party.open", { channel: GENERAL });
  await bo.client.partyDo(id, { join: true });
  expect(await ada.client.partyDo(id, { leave: true })).toMatchObject({ host: BO, players: [{ address: BO }] });
  await pass(PARTY.idle);
  expect(await bo.client.party(id)).toMatchObject({ state: "off", why: "Nobody started it.", rounds: [] });
});

test("without a price there is no game, and a round it misses doesn't count", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  await online(ada);
  await online(bo);
  const play = async () => {
    const { id } = await ada.client.act("party.open", { channel: GENERAL });
    await bo.client.partyDo(id, { join: true });
    await bo.client.partyDo(id, { ready: true });
    return id;
  };
  down = true;
  const none = await play();
  await pass(PARTY.countdown);
  expect(await ada.client.party(none)).toMatchObject({ state: "off", why: "Coinbase isn't answering, so there are no prices to play with.", rounds: [] });

  down = false;
  const id = await play();
  await pass(PARTY.countdown);
  const r = last(await ada.client.partyDo(id, { price: last(await ada.client.party(id)).from }));
  await pass(PARTY.pick + PARTY.grace + 1);
  down = true;
  await pass(r.endsAt + 700 - Date.now());
  expect(await ada.client.party(id)).toMatchObject({ state: "on", players: [{ points: 0 }, { points: 0 }], rounds: [{ state: "void", why: "Coinbase didn't answer, so this round doesn't count." }] });
  await pass(PARTY.show);
  expect(await ada.client.party(id)).toMatchObject({ state: "off", rounds: [{ n: 1 }] });
  vi.restoreAllMocks();
}, 20_000);

test("points, the chart's reach, and a price between two pages", async () => {
  const lines = (l: Record<string, number>) => new Map(Object.entries(l).map(([k, v]) => [k, BigInt(v)]));
  const pts = (l: Record<string, number>, price: number) => Object.fromEntries(score(lines(l), BigInt(price)).map((s) => [s.who, s.points]));
  expect(pts({ a: 100, b: 103, c: 110, d: 200 }, 100)).toEqual({ a: 3, b: 2, c: 1, d: 0 });
  expect(pts({ a: 95, b: 105, c: 110 }, 100)).toEqual({ a: 3, b: 3, c: 1 });
  expect(pts({ a: 100, b: 105, c: 95, d: 120 }, 100)).toEqual({ a: 3, b: 2, c: 2, d: 0 });
  expect(pts({}, 100)).toEqual({});

  const prices = recorded(7);
  const at = tape.from + 200_000;
  vi.setSystemTime(tape.until);
  for (const s of PARTY_COINS) {
    const from = lastTrade(s, at);
    const band = Number(decimal(bandOf(units(from), await prices.minutes(s, at)))) / Number(from);
    expect(band, s).toBeGreaterThan(0.0001);
    expect(band, s).toBeLessThan(0.02);
  }
  // XLM trades seldom enough that the pages reach back far.
  const early = Date.parse(tape.coins.XLM.trades[17].time);
  expect(await prices.at("XLM", early)).toBe(lastTrade("XLM", early));
  expect(asked.filter((p) => p.includes("XLM-USD/trades")).length).toBeGreaterThan(1);
  expect(bandOf(units("100"), Array(15).fill(0n))).toBe(units("0.02")); // a coin that stands still
  for (const bad of ["", "1e5", "-1", "0x1", "1.12345678901", "NaN"]) expect(() => units(bad)).toThrow();
  expect([units("0.1117"), decimal(1_117_000_000n), decimal(units("45396.03000000")), decimal(units("20"))]).toEqual([1_117_000_000n, "0.1117", "45396.03", "20"]);
});

test("a game that was on when the server stopped is called off", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const file = `${mkdtempSync(`${tmpdir()}/agon-party-`)}/social.db`;
  const before = await new World({ file, prices: recorded() }).start();
  const ada = await before.enter(ADA);
  const { id } = await ada.client.act("party.open", { channel: GENERAL });
  await before.stop();
  const after = await new World({ file, prices: recorded() }).start();
  const again = await after.enter(ADA);
  expect(await again.client.party(id)).toMatchObject({ state: "off", why: "The server started again, so this game broke off." });
  expect((await again.client.messages(GENERAL)).messages.at(-1)!.card).toMatchObject({ kind: "party", state: "off" });
  await after.stop();
}, 20_000);
