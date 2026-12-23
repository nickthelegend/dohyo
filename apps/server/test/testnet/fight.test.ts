/**
 * One fight on testnet, followed over the live stream from the open corner to the result, by the two who fight it and
 * by somebody who only watches. It takes about ten minutes, because a bell is a bell.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { Agon, JOIN_LEAD, clashChannel, fundFromFriendbot, market, nextBoundary, returnOf, roomChannel, statusOf, xlmToStroops, type Card, type ClashCard, type SocialClient, type SocialEvent } from "@dohyo/sdk";
import { App, SITE } from "./app.ts";
import { ScriptPasskey, makeAccount } from "./script-account.ts";

const app = new App();
interface Follower {
  client: SocialClient;
  events: SocialEvent[];
  stop: () => void;
}
const [adaKey, boKey] = [new ScriptPasskey(), new ScriptPasskey()];
let [ada, bo] = ["", ""];
const followers: Follower[] = [];
function follow(client: SocialClient): Follower {
  const events: SocialEvent[] = [];
  const f = { client, events, stop: client.listen({ onEvent: (e) => events.push(e) }) };
  followers.push(f);
  return f;
}

beforeAll(async () => {
  await app.start();
  const [a, b] = await Promise.all([makeAccount(adaKey), makeAccount(boKey), app.until("sign-in and the relay", () => /sign-in ready/.test(app.log) && /relay and keeper funded/.test(app.log), 150_000)]);
  [ada, bo] = [a.address, b.address];
  await Promise.all([fundFromFriendbot(ada), fundFromFriendbot(bo)]);
}, 240_000);
afterAll(async () => {
  for (const f of followers) f.stop();
  await app.stop();
});

it("open, matched, live and settled reach everybody who follows it, each once", async () => {
  const agon = new Agon();
  // The one who watches has a connection that can break.
  let line = new AbortController();
  const shaky: typeof fetch = (url, init) => (line.signal.aborted ? Promise.reject(new Error("offline")) : fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, line.signal]) : line.signal }));
  const [a, b, out] = [follow(app.client()), follow(app.client()), follow(app.client(shaky))];
  await a.client.signIn(ada, adaKey.signEntry(SITE));
  await b.client.signIn(bo, boKey.signEntry(SITE));
  // Signing in starts their streams again, with their own events.
  for (const f of [a, b]) f.stop();
  const [ada1, bo1] = [follow(a.client), follow(b.client)];
  await app.until("three streams", () => [ada1, bo1, out].every((f) => f.events.some((e) => e.type === "hello")));
  await app.until("the server to have read testnet", () => out.client.messages(roomChannel(1)).then(() => true, () => false));

  const bell = nextBoundary(JOIN_LEAD + 60);
  const side = (up: boolean) => ({ market: { feed: market("ETH").feed, symbol: "ETH" }, up });
  // Half an XLM: below the smallest stake that counts for the season.
  const opened = await app.relay(adaKey, await agon.clash.open({ creator: ada, a: side(true), b: side(false), stake: xlmToStroops(0.5), startTs: bell, rounds: 1, invited: bo }));
  expect(opened).toMatchObject({ success: true });
  const id = String(await returnOf<bigint>(opened.data!.hash));
  const [chat, room] = [clashChannel(id), roomChannel(1)];
  for (const f of [ada1, bo1, out]) await f.client.look([chat, room], id);
  const card = await ada1.client.say(room, { text: "Come and take it", card: { kind: "clash", id } });
  expect(card.card).toMatchObject({ kind: "clash", id, status: "Open", a: { player: ada, symbol: "ETH", up: true }, invited: bo });

  const cards = (f: Follower) => f.events.flatMap((e) => (e.type === "card" && e.id === card.id ? [e.card as Card & ClashCard] : []));
  const status = (f: Follower, s: string, ms: number) => app.until(`"${s}" on the stream`, () => cards(f).find((c) => c.status === s), ms);
  const joined = await app.relay(boKey, await agon.clash.join(BigInt(id), bo, side(false)));
  expect(joined).toMatchObject({ success: true });
  for (const f of [ada1, bo1, out]) expect(await status(f, "Matched", 60_000)).toMatchObject({ b: { player: bo, up: false } });
  await app.until("the crowd", () => out.events.some((e) => e.type === "crowd" && e.clash === id && e.watching === 3));

  // Taunts fly only between the bells.
  const sticker = "glaux/come-on";
  await expect(ada1.client.act("taunt.throw", { clash: id, sticker })).rejects.toMatchObject({ code: "NOT_ALLOWED" });
  // The one who watches loses the connection before the bell, and comes back in the middle of the fight.
  const said = await bo1.client.say(chat, { text: "Before the bell" });
  await app.until("that line", () => out.events.some((e) => e.type === "message" && e.message.id === said.id));
  line.abort();
  await new Promise((r) => setTimeout(r, Math.max(0, bell * 1000 + 5_000 - Date.now())));
  await ada1.client.act("taunt.throw", { clash: id, sticker });
  await app.until("the taunt", () => bo1.events.some((e) => e.type === "taunt" && e.clash === id && e.who === ada && e.side === 0 && e.sticker === sticker));
  expect((await ada1.client.people([bo]))[0].presence).toBeUndefined(); // strangers don't see it
  const missed = await bo1.client.say(chat, { text: "While you were gone" });
  await new Promise((r) => setTimeout(r, 2_000));
  expect(out.events.some((e) => e.type === "message" && e.message.id === missed.id)).toBe(false);
  line = new AbortController();
  await app.until("the line that was missed", () => out.events.some((e) => e.type === "message" && e.message.id === missed.id));
  for (const m of [said, missed]) expect(out.events.filter((e) => e.type === "message" && e.message.id === m.id)).toHaveLength(1);
  expect((await out.client.messages(room)).messages.at(-1)!.card).toMatchObject({ status: "Live" });

  // Anybody may settle it once Reflector's price is there.
  const end = bell + 300;
  await new Promise((r) => setTimeout(r, Math.max(0, end * 1000 + 25_000 - Date.now())));
  const settled = await app.until("Reflector's price", async () => {
    const r = await agon.clash.settle(BigInt(id)).then((tx) => app.relay(adaKey, tx), () => undefined);
    return r?.success && r;
  }, 180_000);
  const real = await agon.clash.get(BigInt(id));
  expect(["Settled", "Refunded"]).toContain(statusOf(real.status));
  for (const f of [ada1, bo1, out])
    expect(await status(f, statusOf(real.status), 60_000)).toMatchObject({ winner: real.winner ?? null, a: { start: String(real.a_start), end: String(real.a_end) } });
  // Both fighters are told, once each, and nobody got a state twice in a row.
  for (const [f, who] of [[ada1, ada], [bo1, bo]] as const) {
    // Neither has picked a name, so the other one is called by the ends of the address.
    const rival = (who === ada ? bo : ada).replace(/^(.{4}).*(.{4})$/, "$1…$2");
    const how = !real.winner ? `A draw with ${rival}.` : real.winner === who ? `You beat ${rival}.` : `${rival} beat you.`;
    await app.until("the result's notice", () => f.events.some((e) => e.type === "notice" && e.notice.kind === "fight_ended"));
    expect(f.events.filter((e) => e.type === "notice" && e.notice.kind === "fight_ended").map((e) => (e as Extract<SocialEvent, { type: "notice" }>).notice.text)).toEqual([how]);
    const states = cards(f).map((c) => JSON.stringify({ ...c, checkedAt: 0 }));
    expect(states.filter((s, i) => s === states[i - 1])).toEqual([]);
  }
  console.log(`clash ${id}: open ${opened.data!.hash}, join ${joined.data!.hash}, settle ${settled.data!.hash}; ${statusOf(real.status)}, winner ${real.winner === ada ? "Ada" : real.winner === bo ? "Bo" : "nobody"}`);
}, 1_200_000);
