/** Chat over HTTP: who may say, read and react, and that nobody can do it as somebody else. */
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { SocialClient, checkSignature, memorySessions } from "@dohyo/sdk";
import { Keypair } from "@stellar/stellar-sdk";
import { squadFact } from "../../src/social/facts.ts";
import { ADA, BO, CY, MILON, NIA, World, quiet } from "./harness.ts";

const GENERAL = "squad:1:general";
let w: World;
beforeEach(async () => void (w = await new World().start()));
afterEach(() => w.stop());
const code = (c: string) => expect.objectContaining({ code: c });

test("a squad talks: say, answer, react, delete, and everybody sees it live", async () => {
  const [ada, bo, cy] = [await w.enter(ADA), await w.enter(BO), await w.enter(CY)];
  const live = w.listen(bo.client);
  await live.until("hello", (e) => e.signedIn);

  const hi = await ada.client.say(GENERAL, { text: "Anyone up for BTC?" });
  expect(hi).toMatchObject({ channel: GENERAL, by: "player", author: ADA, name: "Ada", text: "Anyone up for BTC?", signed: true });
  expect((await live.until("message")).message).toMatchObject({ id: hi.id, author: ADA, text: "Anyone up for BTC?" });
  expect((await live.until("message")).message.nonce).toBeUndefined(); // only the sender needs it

  const yes = await bo.client.say(GENERAL, { text: "@Ada yes", replyTo: hi.id, mentions: [ADA] });
  expect(yes.reply).toMatchObject({ id: hi.id, author: ADA, name: "Ada", preview: "Anyone up for BTC?" });
  await cy.client.react(hi.id, "🔥", true);
  await bo.client.react(hi.id, "🔥", true);
  await bo.client.react(hi.id, "🔥", true); // twice is once
  await live.until("reactions", (e) => e.reactions[0]?.count === 2 && e.reactions[0].mine);
  expect((await cy.client.react(hi.id, "🔥", false)).reactions).toEqual([{ emoji: "🔥", count: 1, mine: false }]);

  const me = await ada.client.me();
  expect(me.unreadNotices).toBe(1);
  expect(me.squads[0]).toMatchObject({ id: "1", name: "Iron Lotus", role: "captain", unread: 1, mentions: 1 });
  expect(await ada.client.read(GENERAL, yes.id)).toEqual({ unread: 0, mentions: 0 });
  expect((await ada.client.notices()).notices[0]).toMatchObject({ kind: "mention", who: { address: BO }, message: yes.id, text: "@Ada yes" });

  await expect(cy.client.act("message.delete", { id: yes.id })).rejects.toEqual(code("NOT_ALLOWED"));
  await ada.client.act("message.delete", { id: yes.id }); // the captain may
  await live.until("message_deleted", (e) => e.id === yes.id && e.by === "captain");
  const page = await cy.client.messages(GENERAL);
  expect(page.messages.map((m) => [m.text, m.deleted])).toEqual([["Anyone up for BTC?", undefined], ["", "captain"]]);
  expect(w.db.get("SELECT text, proof FROM messages WHERE id = ?", yes.id)).toEqual({ text: "", proof: "" });
});

test("nobody can post as somebody else, and nothing unsigned gets in", async () => {
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  const mine = ada.sign();
  const refused = async (body: unknown, token: string | null, c: string, status: number) => expect(await ada.post("/act", body, token)).toMatchObject({ status, body: { code: c } });
  await refused(mine, null, "SIGN_IN", 401);
  await refused(mine, "made.up.token", "SIGN_IN", 401);
  await refused(mine, bo.token, "BAD_SIGNATURE", 401);
  await refused(bo.sign({ key: ada.key }), ada.token, "BAD_SIGNATURE", 401);
  await refused(bo.sign({}, ADA), ada.token, "BAD_SIGNATURE", 401);
  await refused({ ...mine, body: { channel: GENERAL, text: "changed on the way" } }, ada.token, "BAD_SIGNATURE", 401);
  await refused({ type: mine.type, body: mine.body }, ada.token, "BAD_INPUT", 400);
  await refused({ ...mine, author: BO }, ada.token, "BAD_INPUT", 400);
  await refused(ada.sign({ body: { channel: GENERAL, text: "hi", author: BO } as never }), ada.token, "BAD_INPUT", 400);
  expect((await bo.client.messages(GENERAL)).messages).toEqual([]);
});

test("a message counts once, however often it is sent", async () => {
  const ada = await w.enter(ADA);
  const once = ada.sign();
  const first = await ada.post("/act", once);
  expect(first.status).toBe(200);
  const second = await ada.post("/act", once);
  expect(second).toMatchObject({ status: 409, body: { code: "REPLAYED", result: { id: first.body.id } } });
  const both = await Promise.all([ada.sign({ body: { channel: GENERAL, text: "twice at once" } })].flatMap((s) => [ada.post("/act", s), ada.post("/act", s)]));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await ada.post("/act", ada.sign({ at: Date.now() - 10 * 60_000 }))).toMatchObject({ status: 400, body: { code: "CLOCK" } });
  expect((await ada.client.messages(GENERAL)).messages).toHaveLength(2);
});

test("an expired token is refused, and the app renews its own without asking", async () => {
  const ada = await w.enter(ADA);
  const old = w.social.x.sign.token({ address: ADA, key: ada.key, home: "localhost:5190" }, Date.now() - 2 * 3_600_000).token;
  expect(await ada.post("/act", ada.sign(), old)).toMatchObject({ status: 401, body: { code: "TOKEN_EXPIRED" } });
  ada.client.session!.token = old;
  await expect(ada.client.say(GENERAL, { text: "still here" })).resolves.toMatchObject({ text: "still here" });
  expect(ada.client.session!.token).not.toBe(old);
});

test("signing out everywhere ends every key of the account at once", async () => {
  const [phone, laptop, bo] = [await w.enter(ADA), await w.enter(ADA), await w.enter(BO)];
  const live = w.listen(laptop.client);
  await live.until("hello");
  await phone.client.signOut(true);
  await live.until("signed_out");
  expect(await laptop.post("/act", laptop.sign())).toMatchObject({ status: 401, body: { code: "KEY_EXPIRED" } });
  expect(await laptop.post("/auth/renew", laptop.sign({ type: "session.renew", body: {} }), null)).toMatchObject({ status: 401, body: { code: "KEY_EXPIRED" } });
  await expect(laptop.client.say(GENERAL, { text: "?" })).rejects.toEqual(code("SIGN_IN"));
  await expect(bo.client.say(GENERAL, { text: "I'm still in" })).resolves.toBeTruthy();
});

test("a squad's channels are closed to everybody else, in every way there is to read them", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  const out = w.visitor();
  const [seen, seenOut] = [w.listen(nia.client), w.listen(out)];
  await Promise.all([seen.until("hello"), seenOut.until("hello")]);
  await nia.client.look([GENERAL]);
  await out.look([GENERAL]);
  const secret = await ada.client.say(GENERAL, { text: "the plan" });

  for (const c of [nia.client, out]) {
    await expect(c.messages(GENERAL)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(c.messages("squad:1:no-such-channel")).rejects.toEqual(code("NOT_ALLOWED"));
    expect((await c.squad("1")).channels).toEqual([]);
    expect((await c.squad("1")).role).toBeNull();
  }
  await expect(nia.client.say(GENERAL, { text: "let me in" })).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(nia.client.react(secret.id, "🔥", true)).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.act("message.delete", { id: secret.id })).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.say("squad:11:general", { text: "look", replyTo: secret.id })).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.read(GENERAL, secret.id)).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(nia.client.typing(GENERAL)).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(ada.client.say(GENERAL, { text: "@Nia", mentions: [NIA] })).rejects.toEqual(code("BAD_INPUT"));
  await quiet();
  expect(JSON.stringify([...seen.events, ...seenOut.events])).not.toContain("the plan");
});

test("rooms and fights are open to read, and signed to write", async () => {
  const out = w.visitor();
  const watcher = w.listen(out);
  await watcher.until("hello");
  await out.look(["room:1", "clash:86"], "86");
  const nia = await w.enter(NIA);
  await nia.client.say("room:1", { text: "Up." });
  expect((await watcher.until("message")).message).toMatchObject({ channel: "room:1", name: "Nia", signed: true });
  await expect(out.say("room:1", { text: "me too" })).rejects.toEqual(code("SIGN_IN"));
  expect((await out.messages("room:1")).messages).toHaveLength(1);
  await expect(out.messages("room:99")).rejects.toEqual(code("NOT_FOUND"));
  await nia.client.look([], "86");
  await watcher.until("crowd", (e) => e.clash === "86" && e.watching === 1);
});

test("script in a message or a name stays harmless text, and characters that lie are refused", async () => {
  const [ada, bo, cy] = [await w.enter(ADA), await w.enter(BO), await w.enter(CY)];
  const nasty = `<script>alert(1)</script><img src=x onerror=alert(1)> & "quotes"`;
  await ada.client.say(GENERAL, { text: nasty });
  const res = await fetch(`${w.base}/social/channels/${encodeURIComponent(GENERAL)}/messages`, { headers: { Authorization: `Bearer ${bo.token}` } });
  expect(res.headers.get("content-type")).toBe("application/json");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(((await res.json()) as { messages: { text: string }[] }).messages[0].text).toBe(nasty);

  const raw = (text: string) => cy.post("/act", cy.sign({ body: { channel: GENERAL, text } }));
  for (const text of ["\u202egnp.exe", "a\u0000b", "  padded  ", "a\n\n\n\nb", "x".repeat(1_001), ""]) expect(await raw(text)).toMatchObject({ status: 400, body: { code: "BAD_INPUT" } });
  for (const name of ["<b>Ada</b>", "Ada\u202e", "Bot", "Milon", "Dohyo", "COACH", "x".repeat(25), ""]) await expect(ada.client.act("profile.edit", { name })).rejects.toEqual(code("BAD_INPUT"));
  for (const sticker of ["../../secret", "https://evil.example/a.png", "one"]) await expect(ada.client.say(GENERAL, { sticker })).rejects.toEqual(code("BAD_INPUT"));
  await expect(ada.client.react(1, "<b>", true)).rejects.toEqual(code("BAD_INPUT"));
});

test("somebody flooding is stopped, and told when to go on", async () => {
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  const all = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => ada.client.say(GENERAL, { text: `spam ${i}` })));
  const no = all.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason);
  expect(no.length).toBeGreaterThanOrEqual(5);
  for (const e of no) expect(e).toMatchObject({ code: "SLOW_DOWN", status: 429 });
  expect(no[0].retryAfter).toBeGreaterThan(0);
  await expect(bo.client.say(GENERAL, { text: "not me" })).resolves.toBeTruthy();
  const big = await fetch(`${w.base}/social/act`, { method: "POST", headers: { Authorization: `Bearer ${ada.token}` }, body: "x".repeat(200_000) }).then((r) => r.status, () => 400);
  expect(big).toBe(400);
});

test("a restart loses nothing, and a reader who was cut off gets what they missed", async () => {
  await w.stop();
  const file = join(mkdtempSync(join(tmpdir(), "agon-social-")), "social.db");
  const secrets = w.secrets;
  w = await new World({ file, secrets }).start();
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  const one = await ada.client.say(GENERAL, { text: "before" });
  await bo.client.react(one.id, "👏", true);
  const { seq } = await bo.client.me();
  await ada.client.say(GENERAL, { text: "while Bo was away" });
  const port = Number(new URL(w.base).port);
  await w.stop();

  w = await new World({ file, secrets, port }).start();
  expect((await bo.client.messages(GENERAL)).messages).toMatchObject([{ text: "before", reactions: [{ emoji: "👏", count: 1, mine: true }] }, { text: "while Bo was away" }]);
  const live = w.listen(bo.client, seq);
  expect((await live.until("message")).message.text).toBe("while Bo was away");
  await ada.client.say(GENERAL, { text: "after" });
  await live.until("message", (e) => e.message.text === "after");
  expect(live.events.filter((e) => e.type === "message")).toHaveLength(2);
});

test("a read whose connection breaks is asked again, once", async () => {
  let n = 0;
  let broken = Infinity;
  const http = createServer((req, res) => void (n++ < broken ? req.socket.destroy() : res.end("[]")));
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  const client = new SocialClient({ server: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, sessions: memorySessions() });
  await expect(client.discover()).rejects.toEqual(code("OFFLINE"));
  expect(n).toBe(2);
  [n, broken] = [0, 1];
  await expect(client.discover()).resolves.toEqual([]);
  http.closeAllConnections();
  await new Promise((ok) => http.close(ok));
});

test("anybody can check who wrote an old message", async () => {
  const ada = await w.enter(ADA);
  const m = await ada.client.say("room:1", { text: "I said this" });
  const { proof } = w.db.get<{ proof: string }>("SELECT proof FROM messages WHERE id = ?", m.id)!;
  expect(checkSignature("localhost:5190", ADA, JSON.parse(proof))).toBe(true);
  expect(checkSignature("localhost:5190", BO, JSON.parse(proof))).toBe(false);
});


test("a second key is labelled in chat and listings without adding a person", async () => {
  const ada = await w.enter(ADA);
  const { facts } = w.social.x;
  const key = Keypair.random();
  const seat = key.publicKey();
  const now = squadFact({
    id: 1n, name: "Iron Lotus", founder: ADA, invite: new Uint8Array(32), created_at: 1n,
    members: [
      { address: ADA, name: "Ada", key: new Uint8Array(97) },
      { address: MILON, name: "Milon", key: new Uint8Array(32) },
      { address: seat, name: "Ada (second key)", key: key.rawPublicKey() },
    ],
  });
  facts.putSquad(now);
  expect((await ada.client.members("1")).find((m) => m.address === seat)).toMatchObject({ name: "Founder’s second key", key: true });
  expect((await ada.client.discover()).find((s) => s.id === "1")).toMatchObject({ members: 2, secondKey: seat });
  expect((await ada.client.squad("1")).counts).toMatchObject({ keyholders: 2, friends: 0 });
  expect((await ada.client.messages(GENERAL)).messages.some((m) => m.text === "The founder added a second key.")).toBe(true);
  expect((await ada.client.search("Ada")).players.some((p) => p.address === seat)).toBe(false);
});
