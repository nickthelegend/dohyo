/** Profiles, follows, blocks, mutes, reports, and who may write to whom. */
import {
  NOTICE_KINDS, SOCIAL_LIMITS, cleanName, dmChannel,
  type Dm, type FollowState, type NameNo, type Named, type NoticeKind, type Person, type Profile, type Settings, type SocialActions,
} from "@dohyo/sdk";
import { brief, clashCard } from "./cards.ts";
import { mayRead, parseChannel, writeChannel } from "./chat.ts";
import { account, apart, art, blocks, count, follows, knows, mutes, nameOf, only, person, squadsOf, text, yes, type Commit, type Context } from "./context.ts";
import { PROVEN, nameKey } from "./db.ts";
import { Refused, refuse } from "./errors.ts";
import { captainLike, imitates, oneAlphabet } from "./names.ts";
import { notify } from "./notices.ts";

type In<K extends keyof SocialActions> = SocialActions[K]["in"];

interface Row {
  address: string;
  name: string;
  picture: string;
  bio: string;
  private: number;
  dms: Settings["dms"];
  notify: string;
  joined_at: number;
}
export const rowOf = (x: Context, address: string) => x.db.get<Row>("SELECT * FROM people WHERE address = ?", address);
/** Somebody's first sign-in, or the first name they signed for, makes them a profile. */
export function meet(x: Context, address: string) {
  x.db.run("INSERT INTO people (address, joined_at) VALUES (?, ?) ON CONFLICT DO NOTHING", address, Date.now());
}

const followOf = (x: Context, who: string, whom: string): FollowState => x.db.get<{ state: FollowState }>("SELECT state FROM follows WHERE who = ? AND whom = ?", who, whom)?.state ?? "none";
const LAST_FIGHTS = 10;

export async function profile(x: Context, address: string, viewer: string | null): Promise<Profile> {
  const p = rowOf(x, address);
  const open = knows(x, viewer, address);
  const n = (sql: string) => x.db.get<{ n: number }>(sql, address)!.n;
  const [record, place] = await Promise.all([x.feed?.stats(address) ?? null, x.feed?.rank(address) ?? null]);
  const fights = open ? [...x.facts.clashes.values()].filter((c) => (c.creator === address || c.joiner === address) && c.joiner).sort((a, b) => b.startTs - a.startTs).slice(0, LAST_FIGHTS) : [];
  return {
    ...person(x, address, viewer), bio: viewer && blocks(x, address, viewer) ? "" : (p?.bio ?? ""), private: !!p?.private, joinedAt: p?.joined_at ?? 0,
    followers: n("SELECT COUNT(*) AS n FROM follows WHERE whom = ? AND state = 'following'"), following: n("SELECT COUNT(*) AS n FROM follows WHERE who = ? AND state = 'following'"),
    you: viewer ? followOf(x, viewer, address) : "none", them: viewer ? followOf(x, address, viewer) : "none", blocked: !!viewer && blocks(x, viewer, address), muted: !!viewer && mutes(x, viewer, address),
    record, rank: place, lastFights: fights.map((c) => clashCard(x, c)),
    techniques: open ? x.bouts.collected(address) : {}, tournament: open ? x.bouts.tournament(address) : null,
    squads: (open ? squadsOf(x, address) : x.facts.keysOf(address)).map((id) => brief(x, id)),
  };
}

export const settingsOf = (p: Row): Settings => {
  const set = JSON.parse(p.notify) as Partial<Record<NoticeKind, boolean>>;
  return { private: !!p.private, dms: p.dms, notify: Object.fromEntries(NOTICE_KINDS.map((k) => [k, set[k] !== false])) as Settings["notify"] };
};

/** A name as somebody may write one. */
function aName(name: unknown): string {
  if (typeof name !== "string" || !name || cleanName(name) !== name) return refuse("BAD_INPUT", `A name is up to ${SOCIAL_LIMITS.name} letters, numbers, spaces and . _ - '.`);
  if (!oneAlphabet(name)) refuse("BAD_INPUT", "Keep to one alphabet in a name. Letters of two look alike, and somebody could pass for somebody else.");
  return name;
}
/** Refuses a name that is somebody else's or looks like it. `viewer` is null for somebody who has no account yet. */
function mustBeFree(x: Context, name: string, viewer: string | null) {
  const like = imitates(x, name) ?? (viewer && name === nameOf(x, viewer) ? null : captainLike(x, name, viewer ?? "")); // what they're called already stays theirs
  if (like) refuse("BAD_INPUT", like);
  if (x.db.get(`SELECT 1 FROM people WHERE name_key = ? AND address != ? AND ${PROVEN}`, nameKey(name), viewer ?? "")) refuse("BAD_INPUT", "That name is taken.");
}
/** The name is this account's to take now. One from before sign-in was never proven, so it gives way. */
function makeFree(x: Context, name: string, viewer: string) {
  mustBeFree(x, name, viewer);
  x.db.run(`UPDATE people SET name = '', name_key = '' WHERE name_key = ? AND address != ? AND NOT ${PROVEN}`, nameKey(name), viewer);
}
/**
 * The name somebody picked with a new account. It came with a transaction that their passkey signed for this very name
 * (named.ts in the SDK), so it is theirs without a sign-in, by the same rules as one from the chat. It fills an empty
 * place only: whoever has a name changes it in the profile.
 */
export function named(x: Context, address: string, n: Named, hash: string) {
  if (x.db.get(`SELECT 1 FROM people WHERE address = ? AND name != '' AND ${PROVEN}`, address)) return;
  if (x.house().has(address) || x.facts.squadOfVault(address)) refuse("NOT_ALLOWED", "Only a player's own account can pick a name.");
  const name = aName(n.name);
  makeFree(x, name, address);
  meet(x, address);
  x.db.run("UPDATE people SET name = ?, name_key = ? WHERE address = ?", name, nameKey(name), address);
  x.db.run("INSERT INTO named (address, name, salt, hash, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (address) DO UPDATE SET name = excluded.name, salt = excluded.salt, hash = excluded.hash, at = excluded.at", address, name, n.salt, hash, Date.now());
  for (const s of squadsOf(x, address)) x.bus.publish(`squad:${s}`, { type: "squad_changed", squad: s });
}
/** Why a name can't be yours, asked before there is an account to give it to, and one like it that can. */
export function whyNot(x: Context, name: unknown, viewer: string | null): NameNo | { why: null } {
  const no = (to: unknown) => {
    try {
      mustBeFree(x, aName(to), viewer);
      return null;
    } catch (e) {
      if (e instanceof Refused && e.code === "BAD_INPUT") return e.message;
      throw e;
    }
  };
  const why = no(name);
  if (!why) return { why: null };
  const like = cleanName(String(name ?? "")), short = Array.from(like).slice(0, SOCIAL_LIMITS.name - 3).join("").trim();
  // A bot's name stays the bot's with any number behind it, so then there is nothing to offer.
  for (const to of short ? [like, ...Array.from({ length: 98 }, (_, i) => `${short} ${i + 2}`)] : []) if (!no(to)) return { why, free: to };
  return { why, free: null };
}

export async function editProfile(x: Context, viewer: string, b: In<"profile.edit">): Promise<Commit<Profile>> {
  only(b, ["name", "bio", "picture"]);
  const set: [string, string][] = [];
  if (b.name !== undefined) set.push(["name", aName(b.name)], ["name_key", nameKey(b.name)]);
  if (b.bio !== undefined) set.push(["bio", text(b.bio, SOCIAL_LIMITS.bio, "A bio")]);
  if (b.picture !== undefined) set.push(["picture", art(b.picture, "That picture")]);
  const now = await profile(x, viewer, viewer);
  return () => {
    if (b.name !== undefined) makeFree(x, b.name, viewer);
    for (const [k, v] of set) x.db.run(`UPDATE people SET ${k} = ? WHERE address = ?`, v, viewer);
    for (const s of squadsOf(x, viewer)) x.bus.publish(`squad:${s}`, { type: "squad_changed", squad: s });
    return { ...now, ...person(x, viewer, viewer), bio: rowOf(x, viewer)!.bio };
  };
}

export function editSettings(x: Context, viewer: string, b: In<"settings.edit">): Commit<Settings> {
  only(b, ["private", "dms", "notify"]);
  if (b.dms !== undefined && b.dms !== "everyone" && b.dms !== "following") refuse("BAD_INPUT", "Messages come from everyone, or from people you follow.");
  if (b.private !== undefined) yes(b.private);
  for (const [k, v] of Object.entries(b.notify ?? {})) if (!(NOTICE_KINDS as readonly string[]).includes(k) || typeof v !== "boolean") refuse("BAD_INPUT", "There is no such notification.");
  return () => {
    if (b.dms) x.db.run("UPDATE people SET dms = ? WHERE address = ?", b.dms, viewer);
    if (b.notify) x.db.run("UPDATE people SET notify = ? WHERE address = ?", JSON.stringify({ ...(JSON.parse(rowOf(x, viewer)!.notify) as object), ...b.notify }), viewer);
    if (b.private !== undefined) {
      x.db.run("UPDATE people SET private = ? WHERE address = ?", b.private ? 1 : 0, viewer);
      // Nothing is left to ask for.
      if (!b.private) x.db.run("UPDATE follows SET state = 'following' WHERE whom = ? AND state = 'requested'", viewer);
    }
    return settingsOf(rowOf(x, viewer)!);
  };
}

/* ------------------------------------------------ follow, block, mute, report */

const known = (x: Context, address: string) =>
  !!rowOf(x, address) || x.house().has(address) || x.facts.keysOf(address).length > 0 || [...x.facts.clashes.values()].some((c) => c.creator === address || c.joiner === address);
function other(x: Context, viewer: string, who: unknown): string {
  const a = account(who);
  if (a === viewer) refuse("BAD_INPUT", "That's you.");
  if (!known(x, a)) refuse("NOT_FOUND", "Nobody with that address has played here yet.");
  return a;
}

export function follow(x: Context, viewer: string, b: In<"person.follow">): Commit<{ you: FollowState }> {
  only(b, ["who", "on"]);
  const who = other(x, viewer, b.who);
  const on = yes(b.on);
  return () => {
    if (!on) x.db.run("DELETE FROM follows WHERE who = ? AND whom = ?", viewer, who);
    else {
      if (apart(x, viewer, who)) refuse("BLOCKED", "You can't follow them.");
      const state = rowOf(x, who)?.private ? "requested" : "following";
      if (x.db.run("INSERT INTO follows (who, whom, state, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", viewer, who, state, Date.now()))
        notify(x, who, state === "requested" ? "follow_request" : "follow", { who: viewer }, `${state}:${viewer}`);
    }
    return { you: followOf(x, viewer, who) };
  };
}
export function answerFollow(x: Context, viewer: string, b: In<"follow.answer">): Commit<{ ok: true }> {
  only(b, ["who", "accept"]);
  const who = other(x, viewer, b.who);
  const accept = yes(b.accept);
  return () => {
    if (followOf(x, who, viewer) !== "requested") refuse("NOT_FOUND", "They aren't asking to follow you.");
    if (accept) {
      x.db.run("UPDATE follows SET state = 'following', at = ? WHERE who = ? AND whom = ?", Date.now(), who, viewer);
      notify(x, who, "follow_accepted", { who: viewer }, `accepted:${viewer}`);
    } else x.db.run("DELETE FROM follows WHERE who = ? AND whom = ?", who, viewer);
    return { ok: true };
  };
}
export function block(x: Context, viewer: string, b: In<"person.block">): Commit<{ ok: true }> {
  only(b, ["who", "on"]);
  const who = other(x, viewer, b.who);
  const on = yes(b.on);
  return () => {
    if (on) {
      x.db.run("INSERT INTO blocks (who, whom, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", viewer, who, Date.now());
      x.db.run("DELETE FROM follows WHERE (who = ? AND whom = ?) OR (who = ? AND whom = ?)", viewer, who, who, viewer);
    } else x.db.run("DELETE FROM blocks WHERE who = ? AND whom = ?", viewer, who);
    const channel = dmChannel(viewer, who);
    const d = dmRow(x, channel);
    if (d) x.bus.publish(`user:${viewer}`, { type: "dm_changed", channel, state: on ? "closed" : (dmState(d, viewer) ?? "closed") });
    return { ok: true };
  };
}
function setMute(x: Context, viewer: string, what: string, on: boolean): { ok: true } {
  if (on) x.db.run("INSERT INTO mutes (who, what) VALUES (?, ?) ON CONFLICT DO NOTHING", viewer, what);
  else x.db.run("DELETE FROM mutes WHERE who = ? AND what = ?", viewer, what);
  return { ok: true };
}
export function mute(x: Context, viewer: string, b: In<"person.mute">): Commit<{ ok: true }> {
  only(b, ["who", "on"]);
  const who = other(x, viewer, b.who);
  return () => setMute(x, viewer, who, yes(b.on));
}
export function muteChannel(x: Context, viewer: string, b: In<"channel.mute">): Commit<{ ok: true }> {
  only(b, ["channel", "on"]);
  const { id } = parseChannel(b.channel);
  return () => (mayRead(x, id, viewer) ? setMute(x, viewer, id, yes(b.on)) : refuse("NOT_ALLOWED", "That channel isn't yours."));
}
export function report(x: Context, viewer: string, b: In<"report">): Commit<{ ok: true }> {
  only(b, ["who", "why", "message", "post"]);
  const who = other(x, viewer, b.who);
  const why = text(b.why, 300, "The reason");
  if (!why) refuse("BAD_INPUT", "Say what is wrong.");
  const message = b.message === undefined ? null : count(b.message, "A message");
  const post = b.post === undefined ? null : count(b.post, "A post");
  return () => {
    const m = message && x.db.get<{ channel: string; author: string }>("SELECT channel, author FROM messages WHERE id = ?", message);
    if (message && (!m || m.author !== who || !mayRead(x, m.channel, viewer))) refuse("NOT_FOUND", "That message isn't theirs.");
    if (post && x.db.get<{ author: string }>("SELECT author FROM posts WHERE id = ?", post)?.author !== who) refuse("NOT_FOUND", "That post isn't theirs.");
    x.db.run("INSERT INTO reports (by, who, why, message, post, at) VALUES (?, ?, ?, ?, ?, ?)", viewer, who, why, message, post, Date.now());
    console.log("[social] a report came in: pnpm --filter @dohyo/server run reports");
    return { ok: true };
  };
}

/* ------------------------------------------------ lists */

const MOST_LISTED = 200;
const listOf = (x: Context, viewer: string | null, rows: { address: string }[]): Person[] => rows.map((r) => person(x, r.address, viewer));
export function followers(x: Context, address: string, viewer: string | null): Person[] {
  if (!knows(x, viewer, address)) refuse("NOT_ALLOWED", "This profile is private.");
  return listOf(x, viewer, x.db.all("SELECT who AS address FROM follows WHERE whom = ? AND state = 'following' ORDER BY at DESC LIMIT ?", address, MOST_LISTED));
}
export function following(x: Context, address: string, viewer: string | null): Person[] {
  if (!knows(x, viewer, address)) refuse("NOT_ALLOWED", "This profile is private.");
  return listOf(x, viewer, x.db.all("SELECT whom AS address FROM follows WHERE who = ? AND state = 'following' ORDER BY at DESC LIMIT ?", address, MOST_LISTED));
}
export const followRequests = (x: Context, viewer: string): Person[] => listOf(x, viewer, x.db.all("SELECT who AS address FROM follows WHERE whom = ? AND state = 'requested' ORDER BY at DESC LIMIT ?", viewer, MOST_LISTED));
export const blockedBy = (x: Context, viewer: string): Person[] => listOf(x, null, x.db.all("SELECT whom AS address FROM blocks WHERE who = ? ORDER BY at DESC", viewer));

/* ------------------------------------------------ direct messages */

interface DmRow {
  channel: string;
  a: string;
  b: string;
  opened_by: string;
  state: "open" | "request" | "declined";
}
const dmRow = (x: Context, channel: string) => x.db.get<DmRow>("SELECT * FROM dms WHERE channel = ?", channel);
/** As one side sees it. Somebody who was turned down isn't told: for them it stays unanswered. */
const dmState = (d: DmRow, viewer: string): Dm["state"] | null => (d.state === "open" ? "open" : d.opened_by === viewer ? "sent" : d.state === "request" ? "request" : null);
function tellBoth(x: Context, d: DmRow) {
  for (const who of [d.a, d.b]) x.bus.publish(`user:${who}`, { type: "dm_changed", channel: d.channel, state: dmState(d, who) ?? "closed" });
}

export function dms(x: Context, viewer: string): Dm[] {
  return x.db
    .all<DmRow>("SELECT * FROM dms WHERE a = ? OR b = ?", viewer, viewer)
    .flatMap((d): Dm[] => {
      const other = d.a === viewer ? d.b : d.a;
      const state = dmState(d, viewer);
      if (!state || blocks(x, viewer, other)) return [];
      const seenUpTo = d.state === "open" ? (x.db.get<{ up_to: number }>("SELECT up_to FROM reads WHERE who = ? AND channel = ?", other, d.channel)?.up_to ?? 0) : 0;
      return [{ ...writeChannel(x, d.channel, viewer), kind: "dm", with: person(x, other, viewer), state, seenUpTo }];
    })
    .sort((p, q) => (q.last?.id ?? 0) - (p.last?.id ?? 0));
}

/** Decides whether a message may go to somebody, and opens or asks for the conversation. Inside the send's transaction. */
export function letterRules(x: Context, a: string, b: string, viewer: string) {
  const to = viewer === a ? b : a;
  if (x.house().has(to)) refuse("NOT_ALLOWED", `${nameOf(x, to)} is a house bot, so it can't read messages.`);
  if (!known(x, to)) refuse("NOT_FOUND", "Nobody with that address has played here yet.");
  if (blocks(x, viewer, to)) refuse("BLOCKED", "You blocked them. Unblock them to write.");
  if (blocks(x, to, viewer)) refuse("BLOCKED", "You can't write to them.");
  const channel = dmChannel(a, b);
  const d = dmRow(x, channel);
  if (!d) {
    const open = rowOf(x, to)?.dms === "everyone" || follows(x, to, viewer);
    if (!open) x.limits.take("stranger", viewer);
    const made: DmRow = { channel, a: [a, b].sort()[0], b: [a, b].sort()[1], opened_by: viewer, state: open ? "open" : "request" };
    x.db.run("INSERT INTO dms (channel, a, b, opened_by, state, at) VALUES (?, ?, ?, ?, ?, ?)", channel, made.a, made.b, viewer, made.state, Date.now());
    tellBoth(x, made);
    if (!open) notify(x, to, "dm_request", { who: viewer, channel }, `dm:${viewer}`);
  } else if (d.state !== "open") {
    if (d.opened_by !== viewer) {
      // Writing back is a yes.
      x.db.run("UPDATE dms SET state = 'open' WHERE channel = ?", channel);
      tellBoth(x, { ...d, state: "open" });
    } else if (x.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE channel = ? AND author = ?", channel, viewer)!.n >= SOCIAL_LIMITS.requestMessages)
      refuse("NOT_ALLOWED", `They haven't answered yet. You can send ${SOCIAL_LIMITS.requestMessages} messages until they do.`);
  }
}
/** Whether two people really talk: read ticks and typing show only then. */
export const talking = (x: Context, channel: string) => dmRow(x, channel)?.state === "open";

export function answerDm(x: Context, viewer: string, b: In<"dm.answer">): Commit<{ ok: true }> {
  only(b, ["channel", "accept"]);
  const accept = yes(b.accept);
  return () => {
    const d = dmRow(x, String(b.channel));
    if (!d || ![d.a, d.b].includes(viewer) || d.opened_by === viewer || d.state !== "request") return refuse("NOT_FOUND", "That request isn't there any more.");
    d.state = accept ? "open" : "declined";
    x.db.run("UPDATE dms SET state = ? WHERE channel = ?", d.state, d.channel);
    if (accept) tellBoth(x, d);
    else x.bus.publish(`user:${viewer}`, { type: "dm_changed", channel: d.channel, state: "closed" });
    return { ok: true };
  };
}


