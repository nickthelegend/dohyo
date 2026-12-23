/**
 * How the fights on testnet were won and which of them count, read from testnet and Coinbase as they are now. It sends
 * nothing. The fights are whatever is there: the last ones with a winner.
 */
import { beforeAll, expect, test } from "vitest";
import { Agon, SEASON, SeasonApi, TECHNIQUES, allSets, coinbaseProduct, setsBetween } from "@dohyo/sdk";
import { Bouts } from "../../src/social/bouts.ts";
import { coinbase } from "../../src/social/coinbase.ts";
import type { Context } from "../../src/social/context.ts";
import { Db } from "../../src/social/db.ts";
import { Facts, Feed, clashFact } from "../../src/social/facts.ts";
import { onChain } from "../../src/still.ts";

const db = new Db(":memory:");
const facts = new Facts(db);
const feed = new Feed(db, facts);
const agon = new Agon();
beforeAll(async () => {
  for (const c of await agon.clash.list(0n, 25)) facts.putClash(clashFact(c));
}, 60_000);

test("the last fights with a winner each get a name from Coinbase's minutes", async () => {
  const days = await onChain(agon).days(Date.now());
  const named: string[] = [];
  const bouts = new Bouts({ db, facts, feed, house: () => new Map(), bus: { flush() {} } } as unknown as Context, coinbase(), () => days, (id) => named.push(id));
  const won = [...facts.clashes.values()].filter((c) => c.status === "Settled" && c.winner);
  if (!won.length) return expect.unreachable("there is no fight with a winner among the last 25 on testnet");
  for (let i = 0; i < 60 && named.length < Math.min(8, won.length); i++) {
    bouts.tick();
    await bouts.settled();
    await new Promise((r) => setTimeout(r, 250));
  }
  expect(named).toHaveLength(Math.min(8, won.length));
  for (const id of named) {
    const c = facts.clashes.get(id)!;
    const b = bouts.of(c);
    console.log(`#${id} ${c.a.symbol} ${c.a.up ? "up" : "down"}, ${c.b.symbol} ${c.b.up ? "up" : "down"}: ${b.technique}, ring ${b.pull?.toFixed(3)} %`);
    expect(TECHNIQUES.map((t) => t.id)).toContain(b.technique);
    // Two coins with a market there were really looked at.
    if (coinbaseProduct(c.a.symbol) && coinbaseProduct(c.b.symbol)) expect(Object.values(bouts.collected(c.winner!)).reduce((n, x) => n + x!, 0)).toBeGreaterThan(0);
  }
}, 60_000);

test("which fights count comes from the Season contracts' events, and the contracts themselves agree", async () => {
  expect(feed.scored).toBe(false);
  await feed.scores();
  expect(feed.scored).toBe(true);
  const ids = [...facts.scored.keys()].map(BigInt).slice(0, 25);
  console.log(`${facts.scored.size} fights scored within the RPC's memory, ${[...facts.scored.values()].filter((s) => s.counted).length} of them counted`);
  expect(ids.length).toBeGreaterThan(0);
  // After a change of contracts a fight of an earlier week is known to the earlier one only.
  const known = await Promise.all(allSets().map((s) => new SeasonApi(undefined, s).recorded(false, ids)));
  expect(ids.map((_, i) => known.some((k) => k[i]))).toEqual(ids.map(() => true));
}, 60_000);

test("the points on the board are of the fights that were counted", async () => {
  await feed.scores();
  const week = Math.floor(Date.now() / 1000 / SEASON);
  // In a week with a change of contracts the later one scores the whole week again, so it can still be behind.
  const changed = setsBetween(week * SEASON, (week + 1) * SEASON - 1).length > 1;
  for (const id of [...facts.scored.keys()]) if (!facts.clashes.has(id)) await feed.clash(id);
  for (const row of (await agon.season.board(BigInt(week))).slice(0, 10)) {
    const mine = [...facts.clashes.values()].filter((c) => (c.creator === row.player || c.joiner === row.player) && facts.scored.get(c.id)?.season === week && facts.scored.get(c.id)!.counted);
    console.log(`${row.player.slice(0, 5)}…: ${mine.length} counted clashes here, ${row.wins} won, ${row.losses} lost, ${row.draws} drawn there`);
    if (changed) expect(mine.length).toBeGreaterThanOrEqual(row.wins + row.losses + row.draws);
    else expect(mine.length).toBe(row.wins + row.losses + row.draws);
  }
}, 170_000);
