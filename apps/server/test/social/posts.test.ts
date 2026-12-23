/** The calls feed, taunts, and the week's squads. Fights are testnet's own, from testnet.json. */
import { afterEach, beforeEach, expect, test } from "vitest";
import { callIn } from "@dohyo/sdk";
import type { ClashFact } from "../../src/social/facts.ts";
import { ADA, NIA, World, quiet, recorded } from "./harness.ts";

let w: World;
beforeEach(async () => void (w = await new World().start()));
afterEach(() => w.stop());
const code = (c: string) => expect.objectContaining({ code: c });
const clash = (id: string) => structuredClone(recorded.find((r) => r.kind === "clash" && r.id === id)!.value) as ClashFact;

test("a call carries a fight of its author's own, read from the chain, and follows it", async () => {
  // Clash 86 on testnet, before and after its bell.
  const end = clash("86");
  const { facts } = w.social.x;
  facts.putClash({ ...end, status: "Matched", winner: null, settledAt: 0 });
  const [author, nia] = [await w.enter(end.creator), await w.enter(NIA)];
  const live = w.listen(nia.client);
  await live.until("hello");

  const p = await author.client.post("XLM is going my way", { kind: "clash", id: "86" });
  expect(p).toMatchObject({ author: { address: end.creator }, text: "XLM is going my way", likes: 0, replies: 0, call: { kind: "clash", id: "86", status: "Live", stake: end.stake } });
  expect(callIn(p.call as never, end.creator)).toEqual({ symbol: end.a.symbol, up: end.a.up });
  await live.until("post", (e) => e.post.id === p.id && e.post.call?.kind === "clash");

  await expect(nia.client.post("my fight", { kind: "clash", id: "86" })).rejects.toEqual(code("NOT_ALLOWED")); // not hers
  await expect(nia.client.act("post.send", { text: "I'm up 400%", call: { kind: "clash", id: "86", winner: NIA } as never })).rejects.toEqual(code("BAD_INPUT"));
  await expect(nia.client.post("trust me", { kind: "bet", room: 1, lockTs: 1_797_500_100, player: end.creator })).rejects.toEqual(code("CHAIN_DOWN")); // can't be checked here, so it isn't shown
  w.rest();
  await expect(nia.client.post("x".repeat(281))).resolves.toMatchObject({ text: "x".repeat(280) }); // the client cuts it
  expect(await nia.post("/act", nia.sign({ type: "post.send", body: { text: "x".repeat(281) } }))).toMatchObject({ status: 400 });

  facts.putClash(end, "tx-end");
  await live.until("post_changed", (e) => e.id === p.id && e.call?.kind === "clash" && e.call.status === "Settled" && e.call.winner === end.winner);

  w.rest();
  await nia.client.act("post.like", { id: p.id, on: true });
  await nia.client.act("post.like", { id: p.id, on: true });
  const answer = await nia.client.post("Nicely done", undefined, p.id);
  await expect(author.client.post("deeper", undefined, answer.id)).rejects.toEqual(code("BAD_INPUT"));
  expect(await author.client.thread(p.id)).toMatchObject({ post: { likes: 1, liked: false, replies: 1 }, replies: [{ id: answer.id, author: { address: NIA }, parent: p.id, call: null }] });
  expect((await author.client.notices()).notices.map((x) => x.kind).sort()).toEqual(["fight_ended", "like", "reply"]);

  await expect(nia.client.act("post.delete", { id: p.id })).rejects.toEqual(code("NOT_FOUND"));
  await author.client.act("post.delete", { id: p.id });
  await live.until("post_changed", (e) => e.id === p.id && e.deleted === true && e.call === null);
  expect((await nia.client.feed()).posts.map((x) => x.id)).not.toContain(p.id);
  expect((await nia.client.thread(p.id)).post).toMatchObject({ deleted: true, text: "" });
});

test("the feed shows who you follow, and nothing of private or blocked people", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  const live = w.listen(nia.client);
  await live.until("hello");
  await ada.client.post("one");
  await live.until("post", (e) => e.post.text === "one");
  expect((await w.visitor().feed()).posts).toHaveLength(1);
  expect((await nia.client.feed({ following: true })).posts).toEqual([]);
  await nia.client.act("person.follow", { who: ADA, on: true });
  expect((await nia.client.feed({ following: true })).posts).toHaveLength(1);
  await ada.client.act("settings.edit", { private: true });
  expect((await nia.client.feed()).posts).toHaveLength(1); // she follows Ada
  expect((await w.visitor().feed()).posts).toEqual([]);
  await expect(w.visitor().feed({ of: ADA })).rejects.toEqual(code("NOT_ALLOWED"));
  await ada.client.act("person.block", { who: NIA, on: true });
  const { id } = await ada.client.post("two");
  await quiet();
  expect(live.events.filter((e) => e.type === "post")).toHaveLength(1);
  expect((await nia.client.feed()).posts).toEqual([]);
  await expect(nia.client.thread(id)).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.act("post.like", { id, on: true })).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.post("hey", undefined, id)).rejects.toEqual(code("NOT_FOUND"));
});

test("the feed comes in pages without gaps", async () => {
  const ada = await w.enter(ADA);
  for (let i = 0; i < 35; i++) w.db.insert("INSERT INTO posts (author, at, text, proof) VALUES (?, ?, ?, '')", ADA, i, `call ${i}`);
  const one = await ada.client.feed();
  const two = await ada.client.feed({ before: one.posts.at(-1)!.id });
  expect([one.posts.length, one.more, two.posts.length, two.more]).toEqual([30, true, 5, false]);
  expect([...one.posts, ...two.posts].map((p) => p.text)).toEqual(Array.from({ length: 35 }, (_, i) => `call ${34 - i}`));
});

test("a sticker flies from the thrower's corner, to those who watch, while the fight is on", async () => {
  // Clash 85: River Rats against Tall Cranes, moved to now.
  const rat = await w.enter((recorded.find((r) => r.kind === "squad" && r.id === "20")!.value as { founder: string }).founder);
  const nia = await w.enter(NIA);
  const [live, away] = [w.listen(nia.client), w.listen(rat.client)];
  await Promise.all([live.until("hello"), away.until("hello")]);
  await nia.client.look([], "85");
  const throwOne = (p: typeof nia) => p.client.act("taunt.throw", { clash: "85", sticker: "ring/stomp" });
  await expect(throwOne(rat)).rejects.toThrow("only while the fight is on");
  const { facts } = w.social.x;
  facts.putClash({ ...clash("85"), status: "Matched", winner: null, settledAt: 0, startTs: Math.floor(Date.now() / 1000) - 10 });
  await throwOne(rat); // the rats' vault joined, so they stand on the other side
  await throwOne(nia);
  await live.until("taunt", (e) => e.side === 1 && e.sticker === "ring/stomp" && e.name === "Juni");
  await live.until("taunt", (e) => e.side === null && e.who === NIA);
  expect(away.events.filter((e) => e.type === "taunt")).toEqual([]);
  await expect(nia.client.act("taunt.throw", { clash: "85", sticker: "../x" })).rejects.toEqual(code("BAD_INPUT"));
  await expect(nia.client.act("taunt.throw", { clash: "999", sticker: "ring/stomp" })).rejects.toEqual(code("NOT_FOUND"));
});

test("Discover puts the best results first, and the podium waits for testnet rather than guess", async () => {
  const all = await w.visitor().discover();
  expect(all).toHaveLength(21);
  expect(all[0]).toMatchObject({ facts: { wins: 1, warsWon: 1 }, role: null });
  expect(all.map((s) => s.facts.wins * 10 + s.facts.warsWon * 15 + Math.floor(Number(s.facts.balance) / 1e8))).toEqual([...all].map((s) => s.facts.wins * 10 + s.facts.warsWon * 15 + Math.floor(Number(s.facts.balance) / 1e8)).sort((a, b) => b - a));
  await expect(w.visitor().podium()).rejects.toEqual(code("CHAIN_DOWN"));
  // The same squad once more, under the number of a rehearsal's and under a free one.
  const s = w.social.x.facts.squads.get(all[0].id)!;
  for (const id of ["48", "60"]) w.social.x.facts.putSquad({ ...s, id });
  expect((await w.visitor().discover()).map((x) => Number(x.id)).filter((id) => id > 21)).toEqual([60]);
});
