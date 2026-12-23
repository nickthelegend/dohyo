/** Friends, invites, follows, blocks and direct messages. */
import { afterEach, beforeEach, expect, test } from "vitest";
import { dmChannel, type SocialEvent } from "@dohyo/sdk";
import { ADA, BO, JUNI, MILON, NIA, World, quiet } from "./harness.ts";

const GENERAL = "squad:1:general";
let w: World;
beforeEach(async () => void (w = await new World().start()));
afterEach(() => w.stop());
const code = (c: string) => expect.objectContaining({ code: c });
const said = (events: SocialEvent[]) => events.flatMap((e) => (e.type === "message" ? [e.message.text] : []));

test("a friend joins with an invite, and once removed gets nothing more, also on a stream that is still open", async () => {
  const [ada, bo, nia] = [await w.enter(ADA), await w.enter(BO), await w.enter(NIA)];
  await ada.client.say(GENERAL, { text: "before Nia" });
  await expect(nia.client.act("squad.join", { squad: "1" })).rejects.toEqual(code("NOT_ALLOWED")); // by invite only
  const invite = await ada.client.act("invite.make", { squad: "1", hours: 24 });
  expect(w.db.all("SELECT * FROM invites").map((r) => JSON.stringify(r)).join()).not.toContain(invite.code);
  expect(await w.visitor().invited(invite.code)).toMatchObject({ squad: { id: "1", name: "Iron Lotus", role: null }, by: { address: ADA } });

  const live = w.listen(nia.client);
  const captain = w.listen(ada.client);
  await Promise.all([live.until("hello"), captain.until("hello")]);
  const joined = await nia.client.act("squad.join", { squad: "1", code: invite.code });
  expect(joined).toMatchObject({ role: "friend", counts: { keyholders: 3, friends: 1 } });
  expect(joined.channels.map((c) => [c.name, c.unread])).toEqual([["general", 0], ["calls", 0], ["wars", 0]]);
  await captain.until("member_joined", (e) => e.member.address === NIA && e.member.role === "friend" && !e.member.key);
  await nia.client.say(GENERAL, { text: "hi all" });
  await bo.client.say(GENERAL, { text: "welcome" });
  await live.until("message", (e) => e.message.text === "welcome");
  const { seq } = await nia.client.me();

  await expect(bo.client.act("friend.remove", { squad: "1", who: NIA })).rejects.toEqual(code("NOT_ALLOWED")); // not the captain
  await ada.client.act("friend.remove", { squad: "1", who: NIA });
  await live.until("member_left", (e) => e.who === NIA && e.squad === "1");
  await bo.client.say(GENERAL, { text: "about Nia" });
  await bo.client.typing(GENERAL);
  await quiet();
  expect(said(live.events)).toEqual(["hi all", "welcome"]);
  expect(live.events.filter((e) => e.type === "typing")).toEqual([]);
  await expect(nia.client.messages(GENERAL)).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(nia.client.say(GENERAL, { text: "wait" })).rejects.toEqual(code("NOT_ALLOWED"));

  // Coming back with an old place in the stream doesn't open what was closed.
  const later = w.listen(nia.client, seq);
  await later.until("hello");
  await quiet();
  expect(said(later.events)).toEqual([]);
  // Nor does the old link. A new one does.
  await expect(nia.client.act("squad.join", { squad: "1", code: invite.code })).rejects.toEqual(code("NOT_ALLOWED"));
  await quiet(5);
  const again = await ada.client.act("invite.make", { squad: "1", hours: 1, maxUses: 1 });
  await expect(nia.client.act("squad.join", { squad: "1", code: again.code })).resolves.toMatchObject({ role: "friend" });
});

test("an invite stops working when it is used up, ended or out of time, and only the captain makes one", async () => {
  const [ada, bo, nia, juni] = [await w.enter(ADA), await w.enter(BO), await w.enter(NIA), await w.enter(JUNI)];
  await expect(bo.client.act("invite.make", { squad: "1", hours: 24 })).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(nia.client.invites("1")).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(nia.client.act("squad.join", { squad: "1", code: "made-up-code" })).rejects.toEqual(code("NOT_FOUND"));

  const one = await ada.client.act("invite.make", { squad: "1", hours: 24, maxUses: 1 });
  await nia.client.act("squad.join", { squad: "1", code: one.code });
  await expect(juni.client.act("squad.join", { squad: "1", code: one.code })).rejects.toThrow("used up");
  const two = await ada.client.act("invite.make", { squad: "1", hours: 1 });
  await expect(juni.client.act("squad.join", { squad: "11", code: two.code })).rejects.toEqual(code("NOT_FOUND")); // for another squad
  const [record] = await ada.client.invites("1");
  expect(record).not.toHaveProperty("code");
  await ada.client.act("invite.revoke", { squad: "1", id: record.id });
  await expect(juni.client.act("squad.join", { squad: "1", code: two.code })).rejects.toThrow("doesn't work");
  const three = await ada.client.act("invite.make", { squad: "1", hours: 1 });
  w.db.run("UPDATE invites SET expires_at = ? WHERE revoked = 0 AND uses = 0", Date.now() - 1);
  await expect(juni.client.act("squad.join", { squad: "1", code: three.code })).rejects.toThrow("run out");

  await ada.client.act("squad.edit", { squad: "1", joining: "open" });
  await expect(juni.client.act("squad.join", { squad: "1" })).resolves.toMatchObject({ role: "friend" });
  // Keys are on chain: this server can't give or take one.
  await expect(ada.client.act("friend.remove", { squad: "1", who: BO })).rejects.toThrow("on chain");
  await expect(bo.client.act("squad.leave", { squad: "1" })).rejects.toThrow("on chain");
  await juni.client.act("squad.leave", { squad: "1" });
  expect((await juni.client.me()).squads.map((s) => s.id)).toEqual(["16"]);
});

test("the captain runs the channels, five more at most, and slow mode holds for the others", async () => {
  const [ada, bo, nia] = [await w.enter(ADA), await w.enter(BO), await w.enter(NIA)];
  await expect(bo.client.act("channel.add", { squad: "1", name: "plans" })).rejects.toEqual(code("NOT_ALLOWED"));
  for (const name of ["plans", "two", "three", "four", "five"]) await ada.client.act("channel.add", { squad: "1", name });
  await expect(ada.client.act("channel.add", { squad: "1", name: "six" })).rejects.toThrow("5 channels");
  await expect(ada.client.act("channel.remove", { channel: GENERAL })).rejects.toThrow("stays");
  w.rest();
  for (const name of ["Plans!", "a b", "<b>", "-x"]) await expect(ada.client.act("channel.add", { squad: "1", name })).rejects.toEqual(code("BAD_INPUT"));
  await expect(nia.client.messages("squad:1:plans")).rejects.toEqual(code("NOT_ALLOWED"));

  await ada.client.act("channel.edit", { channel: "squad:1:plans", topic: "Next war", slowMode: 30 });
  await bo.client.say("squad:1:plans", { text: "one" });
  await expect(bo.client.say("squad:1:plans", { text: "two" })).rejects.toMatchObject({ code: "SLOW_DOWN", retryAfter: 30 });
  await ada.client.say("squad:1:plans", { text: "one" });
  await ada.client.say("squad:1:plans", { text: "two" });
  await ada.client.act("channel.remove", { channel: "squad:1:plans" });
  await expect(bo.client.messages("squad:1:plans")).rejects.toEqual(code("NOT_ALLOWED"));
  expect(w.db.get("SELECT COUNT(*) AS n FROM messages")).toEqual({ n: 0 });
});

test("a stranger's DM is a request: three messages, no ticks, and a no ends it", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  const dm = dmChannel(ADA, NIA);
  const live = w.listen(ada.client);
  await live.until("hello");
  const first = await nia.client.say(dm, { text: "hi Ada" });
  await live.until("dm_changed", (e) => e.state === "request");
  await live.until("notice", (e) => e.notice.kind === "dm_request" && e.notice.who?.address === NIA);
  expect(await ada.client.me()).toMatchObject({ requests: { dms: 1 }, dms: [{ id: dm, state: "request", unread: 1, with: { address: NIA } }] });

  // Reading a request doesn't tell on you.
  await ada.client.read(dm, first.id);
  expect((await nia.client.me()).dms[0]).toMatchObject({ state: "sent", seenUpTo: 0, with: { address: ADA } });
  expect((await nia.client.me()).dms[0].with.presence).toBeUndefined();
  for (const text of ["two", "three"]) await nia.client.say(dm, { text });
  await expect(nia.client.say(dm, { text: "four" })).rejects.toThrow("haven't answered");

  await ada.client.act("dm.answer", { channel: dm, accept: false });
  expect((await ada.client.me()).dms).toEqual([]);
  expect((await nia.client.me()).dms[0].state).toBe("sent"); // not told either
  await expect(nia.client.say(dm, { text: "please" })).rejects.toEqual(code("NOT_ALLOWED"));

  // Ada writes first after all, so they talk, and the ticks show.
  const back = await ada.client.say(dm, { text: "sorry, hello" });
  await nia.client.say(dm, { text: "great" });
  await nia.client.read(dm, back.id);
  await live.until("seen", (e) => e.channel === dm && e.upTo >= back.id);
  expect((await ada.client.me()).dms[0]).toMatchObject({ state: "open", with: { presence: { state: "offline" } } });
  w.rest();
  await expect(nia.client.say(dmChannel(NIA, MILON), { text: "hello bot" })).rejects.toThrow("house bot");
});

test("a DM is for its two people only", async () => {
  const [ada, nia, juni] = [await w.enter(ADA), await w.enter(NIA), await w.enter(JUNI)];
  const dm = dmChannel(ADA, NIA);
  const live = w.listen(juni.client);
  await live.until("hello");
  await juni.client.look([dm]);
  await nia.client.say(dm, { text: "between us" });
  await expect(juni.client.messages(dm)).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(juni.client.say(dm, { text: "me too" })).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(juni.client.act("dm.answer", { channel: dm, accept: true })).rejects.toEqual(code("NOT_FOUND"));
  // The other way of writing the same pair isn't a second conversation.
  await expect(ada.client.messages(`dm:${[ADA, NIA].sort().reverse().join("~")}`)).rejects.toEqual(code("BAD_INPUT"));
  await quiet();
  expect(JSON.stringify(live.events)).not.toContain("between us");
});

test("somebody blocked can't write, follow, react or see that you're here", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  const dm = dmChannel(ADA, NIA);
  await ada.client.act("person.follow", { who: NIA, on: true });
  await nia.client.act("person.follow", { who: ADA, on: true });
  await nia.client.say(dm, { text: "we talk" }); // Ada follows Nia, so it needs no request
  expect((await ada.client.me()).dms[0].state).toBe("open");
  const post = await ada.client.say("room:1", { text: "up" });
  const live = w.listen(ada.client);
  await live.until("hello");

  await ada.client.act("person.block", { who: NIA, on: true });
  await expect(nia.client.say(dm, { text: "hey?" })).rejects.toEqual(code("BLOCKED"));
  await expect(ada.client.say(dm, { text: "bye" })).rejects.toThrow("Unblock");
  await expect(nia.client.act("person.follow", { who: ADA, on: true })).rejects.toEqual(code("BLOCKED"));
  await expect(nia.client.react(post.id, "🔥", true)).rejects.toEqual(code("BLOCKED"));
  await nia.client.say("room:1", { text: "@Ada", mentions: [ADA], replyTo: post.id });
  await quiet();
  expect(live.events.filter((e) => e.type === "notice")).toEqual([]);
  const me = await ada.client.me();
  expect(me).toMatchObject({ dms: [], unreadNotices: 1, blocked: [{ address: NIA }], profile: { followers: 0, following: 0 } }); // the one notice is the follow from before
  const seen = await nia.client.profile(ADA);
  expect([seen.presence, seen.bio, seen.lastFights]).toEqual([undefined, "", []]);

  await ada.client.act("person.block", { who: NIA, on: false });
  await expect(nia.client.say(dm, { text: "thanks" })).resolves.toBeTruthy();
});

test("a private profile is followed by asking, and shows its fights only then", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  await ada.client.act("settings.edit", { private: true });
  expect((await nia.client.act("person.follow", { who: ADA, on: true })).you).toBe("requested");
  expect((await nia.client.profile(ADA)).lastFights).toEqual([]);
  await expect(nia.client.followers(ADA)).rejects.toEqual(code("NOT_ALLOWED"));
  expect(await ada.client.followRequests()).toMatchObject([{ address: NIA, name: "Nia" }]);
  await ada.client.act("follow.answer", { who: NIA, accept: true });
  expect((await nia.client.notices()).notices[0]).toMatchObject({ kind: "follow_accepted", who: { address: ADA } });
  const open = await nia.client.profile(ADA);
  expect(open).toMatchObject({ you: "following", followers: 1, private: true, presence: { state: "offline" } });
  expect(await nia.client.followers(ADA)).toMatchObject([{ address: NIA }]);
  await expect(ada.client.act("follow.answer", { who: NIA, accept: true })).rejects.toEqual(code("NOT_FOUND"));
  await expect(nia.client.act("person.follow", { who: NIA, on: true })).rejects.toEqual(code("BAD_INPUT"));
});

test("squadmates see each other come, go and watch a fight; strangers don't", async () => {
  const [ada, bo, nia] = [await w.enter(ADA), await w.enter(BO), await w.enter(NIA)];
  const [live, far] = [w.listen(bo.client), w.listen(nia.client)];
  await Promise.all([live.until("hello"), far.until("hello")]);
  const here = w.listen(ada.client);
  await live.until("presence", (e) => e.who === ADA && e.presence.state === "online");
  expect((await bo.client.squad("1")).counts).toMatchObject({ online: 2 });
  await ada.client.look([], "86");
  await live.until("presence", (e) => e.who === ADA && e.presence.state === "watching" && e.presence.clash === "86");
  here.stop();
  await live.until("presence", (e) => e.who === ADA && e.presence.state === "offline", 12_000);
  expect(far.events.filter((e) => e.type === "presence" && e.who === ADA)).toEqual([]);
  expect((await nia.client.people([ADA]))[0].presence).toBeUndefined();
}, 20_000);

test("a name belongs to whoever signed for it first, and gives way if nobody did", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  w.db.run("INSERT INTO people (address, name, name_key, joined_at) VALUES (?, 'Harrier', 'harrier', 0)", JUNI); // from the old file, unsigned
  expect((await ada.client.act("profile.edit", { name: "harrier", bio: "Fights at noon" })).name).toBe("harrier");
  expect((await ada.client.people([JUNI]))[0].name).toBe("Juni"); // back to the name on chain
  await expect(nia.client.act("profile.edit", { name: "HARRIER" })).rejects.toThrow("That name looks like harrier, the captain of Iron Lotus.");
  expect([ADA, JUNI, NIA].map((a) => w.social.nameOf(a))).toEqual(["harrier", "Juni", "Nia"]); // for share cards
});

test("a report reaches whoever runs the server, and must be about something they did", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  const m = await nia.client.say("room:1", { text: "rude" });
  await ada.client.act("report", { who: NIA, why: "Rude", message: m.id });
  await expect(ada.client.act("report", { who: BO, why: "Rude", message: m.id })).rejects.toEqual(code("NOT_FOUND"));
  expect(w.db.all("SELECT by, who, why, message FROM reports")).toEqual([{ by: ADA, who: NIA, why: "Rude", message: m.id }]);
});

test("in a fight from the opening bell to the closing one, and not while it waits to be settled", () => {
  const { facts } = w.social.x;
  const now = Math.floor(Date.now() / 1000);
  const c = [...facts.clashes.values()].find((f) => f.joiner)!;
  const at = (startTs: number, status: "Open" | "Matched") => {
    facts.putClash({ ...c, id: "900", creator: ADA, joiner: status === "Open" ? null : BO, status, startTs, rounds: 1 });
    return facts.fightOf(ADA)?.id;
  };
  expect([at(now - 10, "Matched"), at(now + 60, "Matched"), at(now - 10, "Open"), at(now - 299, "Matched"), at(now - 301, "Matched")]).toEqual(["900", undefined, undefined, "900", undefined]);
});
