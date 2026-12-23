/** Channels and messages: who may read, who may write, and what a message looks like to the one reading it. */
import {
  BUILTIN_CHANNELS, SOCIAL_LIMITS, dmChannel, squadChannel,
  type Channel, type ChannelKind, type MessagePage, type MessageProof, type Reaction, type Signed, type SocialActions, type SocialMessage,
} from "@dohyo/sdk";
import { account, apart, art, count, isAccount, isBuiltin, mutes, nameOf, only, person, roleIn, text, yes, type Commit, type Context } from "./context.ts";
import { refuse } from "./errors.ts";
import { writeCard } from "./cards.ts";
import type { Scope } from "./bus.ts";

type In<K extends keyof SocialActions> = SocialActions[K]["in"];

export interface MessageRow {
  id: number;
  channel: string;
  by: "player" | "bot" | "coach";
  author: string;
  at: number;
  text: string;
  sticker: string | null;
  reply_to: number | null;
  mentions: string;
  card: string | null;
  hash: string | null;
  coach: string | null;
  deleted: "author" | "captain" | null;
  nonce: string | null;
  proof: string | null;
}
interface ChannelRow {
  id: string;
  squad: string;
  slug: string;
  topic: string;
  slow_mode: number;
}

/** A channel id taken apart, if it is one. It may still name something that doesn't exist. */
export function parseChannel(id: unknown): { id: string; kind: "squad"; squad: string; slug: string } | { id: string; kind: "dm"; a: string; b: string } | { id: string; kind: Exclude<ChannelKind, "squad" | "dm">; of: string } {
  if (typeof id === "string") {
    const squad = /^squad:([1-9]\d{0,11}):([a-z0-9-]{1,24})$/.exec(id);
    if (squad) return { id, kind: "squad", squad: squad[1], slug: squad[2] };
    const open = /^(room|clash|royale):([1-9]\d{0,11})$/.exec(id);
    if (open) return { id, kind: open[1] as "room", of: open[2] };
    const [a, b, more] = id.startsWith("dm:") ? id.slice(3).split("~") : [];
    if (isAccount(a) && isAccount(b) && a !== b && more === undefined && dmChannel(a, b) === id) return { id, kind: "dm", a, b };
  }
  return refuse("BAD_INPUT", "There is no such channel.");
}

export const squadChannels = (x: Context, squad: string) => x.db.all<ChannelRow>("SELECT * FROM channels WHERE squad = ? ORDER BY at, id", squad).sort((p, q) => order(p.slug) - order(q.slug));
const order = (slug: string) => (isBuiltin(slug) ? (BUILTIN_CHANNELS as readonly string[]).indexOf(slug) : 99);
/** The three channels every squad has. */
export function openChannels(x: Context, squad: string) {
  for (const slug of BUILTIN_CHANNELS) x.db.run("INSERT INTO channels (id, squad, slug, at) VALUES (?, ?, ?, 0) ON CONFLICT DO NOTHING", squadChannel(squad, slug), squad, slug);
}

/**
 * Whether somebody may read a channel. A squad's channels are for its members, a DM is for its two people, and rooms
 * and fights are open to anybody. Looks only at what is known here.
 */
export function mayRead(x: Context, id: string, viewer: string | null): boolean {
  let c: ReturnType<typeof parseChannel>;
  try {
    c = parseChannel(id);
  } catch {
    return false;
  }
  if (c.kind === "squad") return !!roleIn(x, c.squad, viewer) && !!x.db.get("SELECT 1 FROM channels WHERE id = ?", id);
  if (c.kind === "dm") return viewer === c.a || viewer === c.b;
  return c.kind === "room" ? x.facts.rooms.has(Number(c.of)) : c.kind === "clash" ? x.facts.clashes.has(c.of) : x.facts.royales.has(c.of);
}
/** The same, with the reason. A stranger isn't told whether a squad's channel exists. */
export function mustRead(x: Context, id: unknown, viewer: string | null) {
  const c = parseChannel(id);
  if (mayRead(x, c.id, viewer)) return c;
  if (c.kind === "squad") return refuse("NOT_ALLOWED", viewer ? "Only this squad's members can read that." : "Sign in to read your squad's channels.");
  if (c.kind === "dm") return refuse("NOT_ALLOWED", "That conversation isn't yours.");
  return refuse("NOT_FOUND", "There is no such chat.");
}
/** Asks testnet about a fight or room this server hasn't heard of, so that its chat opens the moment it exists. */
export async function meetChannel(x: Context, id: unknown) {
  const c = parseChannel(id);
  if (!x.feed) return;
  if (c.kind === "clash" && !x.facts.clashes.has(c.of)) await x.feed.clash(c.of);
  if (c.kind === "royale" && !x.facts.royales.has(c.of)) await x.feed.royale(c.of);
  if (c.kind === "room" && !x.facts.rooms.has(Number(c.of))) await x.feed.room(Number(c.of));
}

/* ------------------------------------------------ writing a message out */

const PREVIEW = 90;
export function preview(m: Pick<MessageRow, "text" | "sticker" | "card" | "deleted" | "coach">): string {
  if (m.deleted) return "Deleted";
  if (m.text) return Array.from(m.text.replace(/\s+/g, " ")).slice(0, PREVIEW).join("");
  if (m.sticker) return "Sticker";
  if (m.coach) return "No answer";
  return m.card ? { clash: "A fight", royale: "A royale", bet: "A bet", vote: "A vote", squad: "A squad", party: "A game" }[(JSON.parse(m.card) as { kind: "clash" }).kind] : "";
}

export function reactionsOf(x: Context, id: number, viewer: string | null): Reaction[] {
  return x.db
    .all<{ emoji: string; n: number; mine: number }>("SELECT emoji, COUNT(*) AS n, MAX(who = ?) AS mine FROM reactions WHERE message = ? GROUP BY emoji ORDER BY MIN(at), emoji", viewer ?? "", id)
    .map((r) => ({ emoji: r.emoji, count: r.n, mine: !!r.mine }));
}

export const row = (x: Context, id: number) => x.db.get<MessageRow>("SELECT * FROM messages WHERE id = ?", id);

const NAMES = { bot: "Bot", coach: "Coach" };
export function writeMessage(x: Context, m: MessageRow, viewer: string | null): SocialMessage {
  const who = m.by === "player" ? person(x, m.author, null) : { name: NAMES[m.by], picture: "" };
  const out: SocialMessage = {
    id: m.id, channel: m.channel, by: m.by, author: m.author, name: who.name, picture: who.picture, at: m.at, text: m.deleted ? "" : m.text,
    mentions: m.deleted ? [] : JSON.parse(m.mentions), reactions: m.deleted ? [] : reactionsOf(x, m.id, viewer), signed: m.by !== "player" || m.proof !== null,
  };
  if (m.deleted) return { ...out, deleted: m.deleted };
  if (m.sticker) out.sticker = m.sticker;
  const card = m.card && writeCard(x, JSON.parse(m.card));
  if (card) out.card = card;
  if (m.nonce && viewer === m.author) out.nonce = m.nonce;
  if (m.hash) out.hash = m.hash;
  if (m.coach) out.coach = JSON.parse(m.coach) as SocialMessage["coach"];
  if (m.reply_to) {
    const r = row(x, m.reply_to);
    if (r) out.reply = { id: r.id, author: r.author, name: r.by === "player" ? nameOf(x, r.author) : NAMES[r.by], preview: preview(r), ...(r.deleted ? { gone: true } : {}) };
  }
  return out;
}

/** What a message's author signed. A message nobody may read and one that isn't there get the same answer. */
export function proofOf(x: Context, id: number, viewer: string | null): MessageProof {
  const m = row(x, id);
  if (!m || !mayRead(x, m.channel, viewer)) return refuse("NOT_FOUND", viewer ? "There is no such message, or it isn't yours to read." : "There is no such message, or it needs a sign-in.");
  if (m.deleted) return refuse("NOT_FOUND", "That message was deleted, and its signature with it.");
  if (m.by !== "player") return refuse("NOT_FOUND", m.by === "coach" ? "The coach wrote that, so no player signed it." : `The app's bot wrote that, so no player signed it.${m.hash ? ` It speaks of transaction ${m.hash}.` : ""}`);
  if (!m.proof) return refuse("NOT_FOUND", "That message is from before chat was signed, so there is nothing to check.");
  const signed = JSON.parse(m.proof) as Signed<"message.send">;
  const { home, approval } = x.db.get<{ home: string; approval: string }>("SELECT home, approval FROM keys WHERE key = ?", signed.key)!;
  return { message: id, author: m.author, home, signed, approval };
}

/** One page, oldest first: the newest, the one before a message, or the one around it. */
export function page(x: Context, channel: string, viewer: string | null, q: { before?: number; around?: number; limit?: number }): MessagePage {
  const limit = Math.min(100, Math.max(1, q.limit ?? 50));
  const older = (before: number, n: number) => x.db.all<MessageRow>("SELECT * FROM messages WHERE channel = ? AND id < ? ORDER BY id DESC LIMIT ?", channel, before, n).reverse();
  let rows: MessageRow[];
  if (q.around) {
    const half = Math.floor(limit / 2);
    rows = [...older(q.around, half), ...x.db.all<MessageRow>("SELECT * FROM messages WHERE channel = ? AND id >= ? ORDER BY id LIMIT ?", channel, q.around, limit - half)];
  } else rows = older(q.before ?? Number.MAX_SAFE_INTEGER, limit);
  const has = (op: "<" | ">", id: number) => !!x.db.get(`SELECT 1 FROM messages WHERE channel = ? AND id ${op} ?`, channel, id);
  return {
    messages: rows.map((m) => writeMessage(x, m, viewer)),
    before: rows.length > 0 && has("<", rows[0].id),
    after: rows.length > 0 && has(">", rows.at(-1)!.id),
  };
}

/* ------------------------------------------------ read marks */

const MOST_COUNTED = 100;
export function marks(x: Context, channel: string, who: string): { lastRead: number; unread: number; mentions: number } {
  const lastRead = x.db.get<{ up_to: number }>("SELECT up_to FROM reads WHERE who = ? AND channel = ?", who, channel)?.up_to ?? 0;
  const n = (extra: string, ...p: string[]) =>
    x.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM messages WHERE channel = ? AND id > ? AND author != ? AND deleted IS NULL ${extra} LIMIT ${MOST_COUNTED})`, channel, lastRead, who, ...p)!.n;
  return { lastRead, unread: n(""), mentions: n("AND instr(mentions, ?) > 0", who) };
}
export function readUpTo(x: Context, channel: string, who: string, upTo: number) {
  const newest = x.db.get<{ id: number | null }>("SELECT MAX(id) AS id FROM messages WHERE channel = ? AND id <= ?", channel, upTo)?.id ?? 0;
  const moved = newest && x.db.run("INSERT INTO reads (who, channel, up_to) VALUES (?, ?, ?) ON CONFLICT (who, channel) DO UPDATE SET up_to = excluded.up_to WHERE excluded.up_to > reads.up_to", who, channel, newest);
  const m = marks(x, channel, who);
  if (moved) {
    x.bus.publish(`user:${who}`, { type: "read", channel, ...m });
    const c = parseChannel(channel);
    // Somebody whose request is waiting isn't told that it was read.
    if (c.kind === "dm" && x.db.get("SELECT 1 FROM dms WHERE channel = ? AND state = 'open'", channel)) x.bus.publish(`user:${c.a === who ? c.b : c.a}`, { type: "seen", channel, upTo: newest });
  }
  return m;
}
/** Somebody new starts with nothing unread. */
export function startReading(x: Context, squad: string, who: string) {
  for (const c of squadChannels(x, squad)) {
    const newest = x.db.get<{ id: number | null }>("SELECT MAX(id) AS id FROM messages WHERE channel = ?", c.id)?.id ?? 0;
    x.db.run("INSERT INTO reads (who, channel, up_to) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET up_to = MAX(up_to, excluded.up_to)", who, c.id, newest);
  }
}

export function writeChannel(x: Context, id: string, viewer: string): Channel {
  const c = parseChannel(id);
  const r = c.kind === "squad" ? x.db.get<ChannelRow>("SELECT * FROM channels WHERE id = ?", id) : undefined;
  const last = x.db.get<MessageRow>("SELECT * FROM messages WHERE channel = ? ORDER BY id DESC LIMIT 1", id);
  return {
    id, kind: c.kind,
    name: c.kind === "squad" ? c.slug : c.kind === "dm" ? nameOf(x, c.a === viewer ? c.b : c.a) : c.kind === "room" ? (x.facts.rooms.get(Number(c.of))?.name ?? "") : `#${c.of}`,
    topic: r?.topic ?? "", ...(c.kind === "squad" ? { squad: c.squad, builtin: isBuiltin(c.slug) } : {}), slowMode: r?.slow_mode ?? 0,
    last: last ? { id: last.id, at: last.at, author: last.author, name: last.by === "player" ? nameOf(x, last.author) : NAMES[last.by], preview: preview(last) } : null,
    ...marks(x, id, viewer), muted: mutes(x, viewer, id),
  };
}

/* ------------------------------------------------ actions */

const EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
export const scopeOf = (channel: string): Scope => `channel:${channel}`;

/** What a message brings beyond this file: a checked card, and what happens after it is said. */
export interface Hooks {
  card(ref: unknown, channel: string, viewer: string): Promise<string>;
  /** A DM's own rules: requests, blocks. Runs inside the transaction, before the message is kept. */
  dm(a: string, b: string, viewer: string): void;
  said(m: MessageRow, viewer: string): void;
}

export async function send(x: Context, viewer: string, s: Signed<"message.send">, hooks: Hooks): Promise<Commit<SocialMessage>> {
  const b = s.body;
  only(b, ["channel", "text", "sticker", "replyTo", "mentions", "card"]);
  await meetChannel(x, b.channel);
  const c = mustRead(x, b.channel, viewer);
  const said = b.text === undefined ? "" : text(b.text, SOCIAL_LIMITS.text, "A message");
  const sticker = b.sticker === undefined ? null : art(b.sticker, "That sticker");
  if (!said && !sticker && !b.card) refuse("BAD_INPUT", "Write something first.");
  if (sticker !== null && !/\//.test(sticker)) refuse("BAD_INPUT", "That sticker isn't one of the app's own.");
  const mentions = [...new Set(b.mentions === undefined ? [] : Array.isArray(b.mentions) ? b.mentions.map(account) : refuse("BAD_INPUT", "Mentions are a list."))];
  if (mentions.length > SOCIAL_LIMITS.mentions) refuse("BAD_INPUT", `You can mention ${SOCIAL_LIMITS.mentions} people at most.`);
  if (b.replyTo !== undefined) count(b.replyTo, "A message");
  const card = b.card === undefined ? null : await hooks.card(b.card, c.id, viewer);

  return () => {
    // Checked again: reading the chain took time, and they may have been removed since.
    mustRead(x, c.id, viewer);
    if (b.replyTo !== undefined && row(x, b.replyTo)?.channel !== c.id) refuse("NOT_FOUND", "The message you answer isn't in this chat.");
    for (const m of mentions) if (!mayRead(x, c.id, m)) refuse("BAD_INPUT", `${nameOf(x, m) || "Somebody you mention"} isn't in this chat.`);
    if (c.kind === "dm") hooks.dm(c.a, c.b, viewer);
    if (c.kind === "squad") slow(x, c.id, c.squad, viewer);
    const id = x.db.insert(
      "INSERT INTO messages (channel, author, at, text, sticker, reply_to, mentions, card, nonce, proof) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      c.id, viewer, Date.now(), said, sticker, b.replyTo ?? null, JSON.stringify(mentions), card, s.nonce, JSON.stringify(s),
    );
    const m = row(x, id)!;
    x.bus.publish(scopeOf(c.id), { type: "message", id });
    readUpTo(x, c.id, viewer, id);
    hooks.said(m, viewer);
    return writeMessage(x, m, viewer);
  };
}

/** Slow mode holds for everybody but the captain. */
function slow(x: Context, channel: string, squad: string, viewer: string) {
  const every = x.db.get<ChannelRow>("SELECT * FROM channels WHERE id = ?", channel)?.slow_mode ?? 0;
  if (!every || roleIn(x, squad, viewer) === "captain") return;
  const last = x.db.get<{ at: number | null }>("SELECT MAX(at) AS at FROM messages WHERE channel = ? AND author = ?", channel, viewer)?.at ?? 0;
  const wait = Math.ceil((last + every * 1000 - Date.now()) / 1000);
  if (wait > 0) refuse("SLOW_DOWN", `Slow mode is on here. Try again in ${wait} s.`, { retryAfter: wait });
}

export function remove(x: Context, viewer: string, b: In<"message.delete">): Commit<{ ok: true }> {
  only(b, ["id"]);
  const id = count(b.id, "A message");
  return () => {
    const m = row(x, id);
    if (!m || !mayRead(x, m.channel, viewer)) return refuse("NOT_FOUND", "That message isn't here.");
    if (m.deleted) return { ok: true };
    const c = parseChannel(m.channel);
    const by = m.by === "player" && m.author === viewer ? "author" : c.kind === "squad" && roleIn(x, c.squad, viewer) === "captain" ? "captain" : refuse("NOT_ALLOWED", "You can only delete your own messages.");
    // The words go, and so does the signed copy of them. That there was a message stays.
    x.db.run("UPDATE messages SET deleted = ?, text = '', sticker = NULL, card = NULL, coach = NULL, mentions = '[]', proof = CASE WHEN proof IS NULL THEN NULL ELSE '' END WHERE id = ?", by, id);
    x.db.run("DELETE FROM reactions WHERE message = ?", id);
    x.bus.publish(scopeOf(m.channel), { type: "message_deleted", channel: m.channel, id, by });
    return { ok: true };
  };
}

export function react(x: Context, viewer: string, s: Signed<"message.react">): Commit<{ reactions: Reaction[] }> {
  const b = s.body;
  only(b, ["id", "emoji", "on"]);
  const id = count(b.id, "A message");
  const on = yes(b.on);
  if (typeof b.emoji !== "string" || !EMOJI.test(b.emoji)) refuse("BAD_INPUT", "A reaction is one emoji.");
  return () => {
    const m = row(x, id);
    if (!m || m.deleted || !mayRead(x, m.channel, viewer)) return refuse("NOT_FOUND", "That message isn't here.");
    if (m.author && apart(x, viewer, m.author)) return refuse("BLOCKED", "You can't react to that.");
    if (on) {
      const kinds = reactionsOf(x, id, viewer);
      if (kinds.length >= SOCIAL_LIMITS.reactions && !kinds.some((r) => r.emoji === b.emoji)) refuse("BAD_INPUT", "That message has enough different reactions.");
    }
    const changed = on
      ? x.db.run("INSERT INTO reactions (message, who, emoji, at, proof) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", id, viewer, b.emoji, Date.now(), JSON.stringify(s))
      : x.db.run("DELETE FROM reactions WHERE message = ? AND who = ? AND emoji = ?", id, viewer, b.emoji);
    if (changed) x.bus.publish(scopeOf(m.channel), { type: "reactions", channel: m.channel, id });
    return { reactions: reactionsOf(x, id, viewer) };
  };
}
