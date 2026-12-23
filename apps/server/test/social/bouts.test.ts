/**
 * How real fights were won. The fights are testnet.json's, their minutes are Coinbase's as recorded in fights.json, and
 * the ring's size comes from a real day of Reflector's prices. Whether Coinbase answers today is asked in test/testnet.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PULL, squadChannel, type Day } from "@dohyo/sdk";
import type { ClashFact } from "../../src/social/facts.ts";
import { coinbase } from "../../src/social/coinbase.ts";
import { ADA, BO, MILON, SQUAD, World, quiet, recorded } from "./harness.ts";

const answers = JSON.parse(readFileSync(new URL("./fights.json", import.meta.url), "utf8")) as Record<string, number[][]>;
const file = JSON.parse(readFileSync(new URL("../../../../packages/sdk/test/fixtures/reflector-day.json", import.meta.url), "utf8")) as { from: number; step: number; prices: Record<string, (string | null)[]> };
const measured = new Map<string, Day>(Object.entries(file.prices).map(([s, l]) => [s, new Map(l.flatMap((p, i) => (p ? [[file.from + i * file.step, BigInt(p)] as const] : [])))]));
const fight = (id: string) => recorded.find((r) => r.kind === "clash" && r.id === id)!.value as ClashFact;
const end = (id: string) => (fight(id).startTs + 300 * fight(id).rounds) * 1000;

/** Coinbase as it answered. A fight that wasn't recorded isn't asked about: its answer is an error. */
let down = false;
let cut = 0;
let days: ReadonlyMap<string, Day> | null;
const asked: string[] = [];
const prices = coinbase(async (path) => {
  asked.push(path);
  if (down) throw new Error("Coinbase answered 503");
  if (!answers[path]) throw new Error(`not recorded: ${path}`);
  return answers[path].slice(cut); // the newest come first
});
const GENERAL = squadChannel(SQUAD);
let w: World;
const bouts = () => w.social.x.bouts;
const facts = () => w.social.x.facts;
/** Only these fights wait for their name. */
function only(...ids: string[]) {
  const todo = (bouts() as unknown as { todo: Map<string, number> }).todo;
  for (const id of [...todo.keys()]) if (!ids.includes(id)) todo.delete(id);
}
async function step(times = 1) {
  for (let i = 0; i < times; i++) {
    bouts().tick();
    await bouts().settled();
  }
}
const bout = (id: string) => w.visitor().bout(id);

/** The limits count from the clock, and here it goes back too. */
function clock(ms: number) {
  vi.setSystemTime(ms);
  w.rest();
}

beforeEach(async () => {
  [down, cut, days, asked.length] = [false, 0, measured, 0];
  vi.useFakeTimers({ toFake: ["Date"], now: end("86") + 3_600_000 });
  w = await new World({ prices, days: () => days }).start();
});
afterEach(async () => {
  await w.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("a fight gets one name, from its real minutes, and everybody reads the same", async () => {
  only("1", "3", "9", "61");
  expect(await bout("3")).toMatchObject({ clash: "3", technique: null, counted: null });
  await step();
  expect((await bout("61")).technique).toBe("oshitaoshi"); // the newest first
  expect((await bout("3")).technique).toBeNull();
  await step(3);
  // #3 was nearly lost: at two thirds of the way the winner was behind by most of the ring.
  expect([(await bout("3")).technique, (await bout("1")).technique, (await bout("9")).technique]).toEqual(["utchari", "oshitaoshi", "oshidashi"]);
  const n = asked.length;
  await step(3);
  expect(asked).toHaveLength(n); // once is enough
  // The same on its card, and none on one that nobody has looked at.
  expect(await w.visitor().card({ kind: "clash", id: "3" })).toMatchObject({ winner: fight("3").winner, technique: "utchari" });
  expect(await w.visitor().card({ kind: "clash", id: "4" })).not.toHaveProperty("technique");
});

test("whoever has the fight open is told, and so is a chat with its card while it is news", async () => {
  only("85");
  const ada = await w.enter(ADA);
  const { id } = await ada.client.act("message.send", { channel: GENERAL, card: { kind: "clash", id: "85" } });
  const [watcher, elsewhere] = [w.visitor(), w.visitor()];
  await Promise.all([watcher.look([], "85"), elsewhere.look([], "84")]);
  const [l, m, chat] = [w.listen(watcher), w.listen(elsewhere), w.listen(ada.client)];
  for (const x of [l, m, chat]) await x.until("hello");
  clock(end("85") + 30_000);
  await step();
  expect((await l.until("bout")).bout).toEqual(await bout("85"));
  expect((await l.until("bout")).bout.technique).toBe("oshitaoshi");
  expect((await chat.until("card", (e) => e.id === id)).card).toMatchObject({ id: "85", technique: "oshitaoshi" });
  facts().putScored("85", { season: 2972, counted: true });
  await l.until("bout", (e) => e.bout.counted === true);
  await quiet();
  expect(m.events.filter((e) => e.type === "bout")).toEqual([]);
});

test("the ring's size is measured once and stays", async () => {
  const first = await bout("61");
  expect(first.pull).toBeGreaterThan(0.02);
  days = new Map([...measured].map(([s, d]) => [s, new Map([...d].map(([t, p], i) => [t, i % 2 ? p : (p * 101n) / 100n]))]));
  expect((await bout("61")).pull).toBe(first.pull);
  expect((await bout("62")).pull).toBeGreaterThan(1); // measured on the wild day
  // Without a measurement there is none, until it has been missing so long that the usual one has to do.
  days = null;
  clock(end("76") + 60_000);
  expect((await bout("76")).pull).toBeNull();
  clock(end("76") + 700_000);
  expect((await bout("76")).pull).toBe(PULL);
  // Nobody to fight, no ring.
  expect(await bout("2")).toEqual({ clash: "2", pull: null, technique: null, counted: null, looks: { a: 0, b: 0 } });
  await expect(bout("999")).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("while Coinbase is down there is no name, and later there is", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  only("50");
  down = true;
  await step(5);
  expect(asked).toHaveLength(1); // it waits before it asks again
  clock(Date.now() + 6_000);
  await step(5);
  expect(asked).toHaveLength(2);
  expect((await bout("50")).technique).toBeNull();
  expect(said).toHaveBeenCalledTimes(1);
  down = false;
  clock(Date.now() + 60_000);
  await step();
  expect((await bout("50")).technique).toBe("oshitaoshi");
});

test("a fight that has just ended waits for its last minute", async () => {
  only("71");
  clock(end("71") + 2_000);
  await step();
  expect(asked).toHaveLength(0);
  cut = 1;
  clock(end("71") + 8_000);
  await step();
  expect((await bout("71")).technique).toBeNull();
  cut = 0;
  clock(end("71") + 14_000);
  await step();
  expect((await bout("71")).technique).toBe("oshitaoshi");
});

test("without minutes the name is the plain one, and it isn't collected", async () => {
  only();
  // The recorded fight #9, had it been about gold.
  facts().putClash({ ...fight("9"), id: "900", creator: ADA, winner: ADA, a: { ...fight("9").a, symbol: "XAU" } });
  await step();
  expect(await bout("900")).toMatchObject({ technique: "oshidashi" });
  expect(asked).toHaveLength(0);
  expect((await w.visitor().profile(ADA)).techniques).toEqual({});
});

test("a profile collects what its owner won with, and a private one shows it to nobody else", async () => {
  only("3");
  await step();
  const who = fight("3").winner!;
  const me = await w.enter(who);
  expect((await w.visitor().profile(who)).techniques).toEqual({ utchari: 1 });
  await me.client.act("settings.edit", { private: true });
  expect(await w.visitor().profile(who)).toMatchObject({ techniques: {}, tournament: null });
  expect(await me.client.profile(who)).toMatchObject({ techniques: { utchari: 1 }, tournament: { bouts: [], left: 15 } });
});

test("the card holds this week's counted fights, oldest first", async () => {
  only();
  const week = Math.floor(Date.now() / 1000 / 604_800);
  const at = (n: number, over: Partial<ClashFact> = {}, scored = { season: week, counted: true }) => {
    facts().putClash({ ...fight("9"), id: String(900 + n), creator: BO, joiner: MILON, winner: BO, startTs: fight("9").startTs + 300 * n, ...over });
    facts().putScored(String(900 + n), scored);
  };
  at(3, { winner: MILON });
  at(1);
  at(2);
  at(4, { winner: null });
  at(5, {}, { season: week, counted: false });
  at(6, {}, { season: week - 1, counted: true });
  facts().putClash({ ...fight("9"), id: "990", creator: BO, joiner: MILON, winner: BO }); // nobody has scored it yet
  expect((await w.visitor().profile(BO)).tournament).toEqual({ bouts: [true, true, false], wins: 2, losses: 1, left: 12, up: false });
  expect([(await bout("901")).counted, (await bout("905")).counted, (await bout("990")).counted]).toEqual([true, false, null]);
  expect((await w.visitor().profile(MILON)).tournament).toBeNull(); // a house bot has none
  for (let n = 10; n < 23; n++) at(n);
  expect((await w.visitor().profile(BO)).tournament).toMatchObject({ bouts: [true], left: 14 }); // the sixteenth begins a new one
});

test("names and counts survive a restart, and nothing is worked out twice", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const db = `${mkdtempSync(`${tmpdir()}/dohyo-bouts-`)}/social.db`;
  await w.stop();
  w = await new World({ file: db, prices, days: () => days }).start();
  only("3");
  await step();
  facts().putScored("3", { season: 2972, counted: true });
  facts().putScored("3", { season: 2972, counted: false }); // the contract scores a fight once
  const before = await bout("3");
  expect(before).toMatchObject({ technique: "utchari", counted: true });
  await w.stop();
  w = await new World({ file: db, prices, days: () => null }).start();
  only("3");
  await step();
  expect(await bout("3")).toEqual(before);
  expect(asked).toHaveLength(1);
});
