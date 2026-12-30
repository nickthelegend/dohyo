/**
 * A squad as a server: who is in, its channels, its page. Keyholders and every number come from the chain. Friends,
 * channels, pictures and invites are kept here.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  REHEARSAL_SQUADS, SOCIAL_LIMITS, squadChannel, squadPoints,
  type Channel, type Invite, type InviteRecord, type Person, type SocialActions, type SquadListing, type SquadMate, type SquadRail, type SquadServer,
} from "@dohyo/sdk";
import { brief } from "./cards.ts";
import { squadChannels, startReading, parseChannel, writeChannel } from "./chat.ts";
import { account, art, isBuiltin, membersOf, only, person, presenceOf, roleIn, squadsOf, text, type Commit, type Context } from "./context.ts";
import { refuse } from "./errors.ts";

type In<K extends keyof SocialActions> = SocialActions[K]["in"];
interface SquadRow {
  about: string;
  joining: "open" | "invite";
}
const own = (x: Context, id: string): SquadRow => x.db.get<SquadRow>("SELECT about, joining FROM squads WHERE id = ?", id) ?? { about: "", joining: "invite" };

export function mustSquad(x: Context, id: unknown): string {
  return typeof id === "string" && x.facts.squads.has(id) ? id : refuse("NOT_FOUND", "There is no such squad.");
}
const captain = (x: Context, squad: string, who: string) => roleIn(x, squad, who) === "captain" || refuse("NOT_ALLOWED", "Only the captain can do that.");

export function rail(x: Context, who: string): SquadRail[] {
  return squadsOf(x, who).map((id) => {
    const open = squadChannels(x, id).map((c) => writeChannel(x, c.id, who)).filter((c) => !c.muted);
    const sum = (k: "unread" | "mentions") => open.reduce((n, c) => n + c[k], 0);
    return { ...brief(x, id), role: roleIn(x, id, who)!, unread: sum("unread"), mentions: sum("mentions") };
  });
}

export function mate(x: Context, squad: string, who: string, viewer: string | null): SquadMate {
  const role = roleIn(x, squad, who) ?? "friend";
  const s = x.facts.squads.get(squad)!;
  const since = role === "captain" ? s.createdAt : (x.db.get<{ at: number }>(role === "friend" ? "SELECT since AS at FROM friends WHERE squad = ? AND who = ?" : "SELECT at FROM seats WHERE squad = ? AND who = ?", squad, who)?.at ?? 0);
  if (s.secondKey === who) return { address: who, name: "Founder’s second key", picture: "", role, key: true, since };
  return { ...person(x, who, viewer), role, key: role !== "friend", since };
}
/** Everybody can see who holds a key, because the chain says so. Friends are shown to members only. */
export function mates(x: Context, squad: string, viewer: string | null): SquadMate[] {
  const all = roleIn(x, squad, viewer) ? membersOf(x, squad) : x.facts.squads.get(squad)!.members.map((m) => m.address);
  return all.map((who) => mate(x, squad, who, viewer));
}

export function squadServer(x: Context, id: string, viewer: string | null): SquadServer {
  const s = x.facts.squads.get(id)!;
  const role = roleIn(x, id, viewer);
  const all = membersOf(x, id);
  const states = role ? all.filter((who) => who !== s.secondKey).map((who) => presenceOf(x, who).state) : [];
  return {
    ...brief(x, id), ...own(x, id), vault: s.vault, createdAt: s.createdAt, facts: x.facts.record(id), role,
    channels: role ? squadChannels(x, id).map((c) => writeChannel(x, c.id, viewer!)) : [],
    counts: { keyholders: s.members.length - (s.secondKey ? 1 : 0), friends: all.length - s.members.length, online: states.filter((p) => p !== "offline").length, fighting: states.filter((p) => p === "fighting").length },
  };
}

export function listing(x: Context, id: string, viewer: string | null): SquadListing {
  return { ...brief(x, id), ...own(x, id), facts: x.facts.record(id), members: membersOf(x, id).filter((who) => who !== x.facts.squads.get(id)?.secondKey).length, role: roleIn(x, id, viewer) };
}
/** Best first, by the points its fights, wars and vault are worth. */
export function discover(x: Context, viewer: string | null): SquadListing[] {
  return [...x.facts.squads.keys()].filter((id) => !REHEARSAL_SQUADS.has(id)).map((id) => listing(x, id, viewer)).sort((a, b) => squadPoints(b.facts) - squadPoints(a.facts) || Number(a.id) - Number(b.id));
}

/* ------------------------------------------------ actions */

export function edit(x: Context, viewer: string, b: In<"squad.edit">): Commit<SquadServer> {
  only(b, ["squad", "about", "crest", "banner", "joining"]);
  const id = mustSquad(x, b.squad);
  const set: [string, string][] = [];
  if (b.about !== undefined) set.push(["about", text(b.about, SOCIAL_LIMITS.bio, "About")]);
  if (b.crest !== undefined) set.push(["crest", art(b.crest, "That crest")]);
  if (b.banner !== undefined) set.push(["banner", art(b.banner, "That banner")]);
  if (b.joining !== undefined) set.push(["joining", b.joining === "open" || b.joining === "invite" ? b.joining : refuse("BAD_INPUT", "A squad is open or by invite.")]);
  return () => {
    captain(x, id, viewer);
    x.db.run("INSERT INTO squads (id) VALUES (?) ON CONFLICT DO NOTHING", id);
    for (const [k, v] of set) x.db.run(`UPDATE squads SET ${k} = ? WHERE id = ?`, v, id);
    x.bus.publish(`squad:${id}`, { type: "squad_changed", squad: id });
    return squadServer(x, id, viewer);
  };
}

const slugOf = (name: unknown): string =>
  typeof name === "string" && /^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/.test(name) ? name : refuse("BAD_INPUT", `A channel's name is up to ${SOCIAL_LIMITS.channel} small letters, numbers and dashes.`);

export function addChannel(x: Context, viewer: string, b: In<"channel.add">): Commit<Channel> {
  only(b, ["squad", "name", "topic"]);
  const squad = mustSquad(x, b.squad);
  const slug = slugOf(b.name);
  const topic = b.topic === undefined ? "" : text(b.topic, SOCIAL_LIMITS.topic, "The topic");
  return () => {
    captain(x, squad, viewer);
    const have = squadChannels(x, squad);
    if (have.some((c) => c.slug === slug)) refuse("BAD_INPUT", `There is a #${slug} already.`);
    if (have.filter((c) => !isBuiltin(c.slug)).length >= SOCIAL_LIMITS.extraChannels) refuse("BAD_INPUT", `A squad can add ${SOCIAL_LIMITS.extraChannels} channels.`);
    const id = squadChannel(squad, slug);
    x.db.run("INSERT INTO channels (id, squad, slug, topic, at) VALUES (?, ?, ?, ?, ?)", id, squad, slug, topic, Date.now());
    x.bus.publish(`squad:${squad}`, { type: "squad_changed", squad });
    return writeChannel(x, id, viewer);
  };
}

function mine(x: Context, viewer: string, id: unknown) {
  const c = parseChannel(id);
  if (c.kind !== "squad") return refuse("NOT_ALLOWED", "Only a squad's channels can be changed.");
  captain(x, c.squad, viewer);
  if (!x.db.get("SELECT 1 FROM channels WHERE id = ?", c.id)) refuse("NOT_FOUND", "There is no such channel.");
  return c;
}
export function editChannel(x: Context, viewer: string, b: In<"channel.edit">): Commit<Channel> {
  only(b, ["channel", "topic", "slowMode"]);
  const topic = b.topic === undefined ? undefined : text(b.topic, SOCIAL_LIMITS.topic, "The topic");
  if (b.slowMode !== undefined && !(SOCIAL_LIMITS.slowMode as readonly number[]).includes(b.slowMode)) refuse("BAD_INPUT", `Slow mode is ${SOCIAL_LIMITS.slowMode.join(", ")} seconds.`);
  return () => {
    const c = mine(x, viewer, b.channel);
    if (topic !== undefined) x.db.run("UPDATE channels SET topic = ? WHERE id = ?", topic, c.id);
    if (b.slowMode !== undefined) x.db.run("UPDATE channels SET slow_mode = ? WHERE id = ?", b.slowMode, c.id);
    x.bus.publish(`squad:${c.squad}`, { type: "squad_changed", squad: c.squad });
    return writeChannel(x, c.id, viewer);
  };
}
export function removeChannel(x: Context, viewer: string, b: In<"channel.remove">): Commit<{ ok: true }> {
  only(b, ["channel"]);
  return () => {
    const c = mine(x, viewer, b.channel);
    if (isBuiltin(c.slug)) refuse("NOT_ALLOWED", `#${c.slug} stays.`);
    // Its messages go with it, so a new channel by the same name starts empty.
    x.db.run("DELETE FROM reactions WHERE message IN (SELECT id FROM messages WHERE channel = ?)", c.id);
    for (const table of ["messages", "reads"]) x.db.run(`DELETE FROM ${table} WHERE channel = ?`, c.id);
    x.db.run("DELETE FROM channels WHERE id = ?", c.id);
    x.bus.publish(`squad:${c.squad}`, { type: "squad_changed", squad: c.squad });
    return { ok: true };
  };
}

/* ---- friends and invites ---- */

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");
interface InviteRow {
  id: string;
  squad: string;
  by: string;
  at: number;
  expires_at: number;
  uses: number;
  max_uses: number;
  revoked: number;
}
function working(x: Context, code: unknown): InviteRow {
  const i = typeof code === "string" && /^[\w-]{8,64}$/.test(code) ? x.db.get<InviteRow>("SELECT * FROM invites WHERE code_hash = ?", hashOf(code)) : undefined;
  if (!i || i.revoked || !x.facts.squads.has(i.squad)) return refuse("NOT_FOUND", "That invite doesn't work. Ask for a new one.");
  if (i.expires_at <= Date.now()) return refuse("NOT_FOUND", "That invite has run out. Ask for a new one.");
  if (i.max_uses && i.uses >= i.max_uses) return refuse("NOT_FOUND", "That invite has been used up. Ask for a new one.");
  return i;
}
export function invited(x: Context, code: unknown, viewer: string | null): { squad: SquadListing; by: Person; expiresAt: number } {
  const i = working(x, code);
  return { squad: listing(x, i.squad, viewer), by: person(x, i.by, null), expiresAt: i.expires_at };
}
export function makeInvite(x: Context, viewer: string, b: In<"invite.make">): Commit<Invite> {
  only(b, ["squad", "hours", "maxUses"]);
  const squad = mustSquad(x, b.squad);
  if (!(SOCIAL_LIMITS.inviteHours as readonly number[]).includes(b.hours)) refuse("BAD_INPUT", `An invite lasts ${SOCIAL_LIMITS.inviteHours.join(", ")} hours.`);
  const maxUses = b.maxUses ?? 0;
  if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1_000) refuse("BAD_INPUT", "An invite can be used up to 1,000 times. 0 is no limit.");
  return () => {
    captain(x, squad, viewer);
    if (inviteRecords(x, squad).length >= 20) refuse("BAD_INPUT", "This squad has 20 invites already. End one first.");
    const code = randomBytes(12).toString("base64url");
    const now = Date.now();
    const expiresAt = now + b.hours * 3_600_000;
    x.db.run("INSERT INTO invites (id, code_hash, squad, by, at, expires_at, max_uses) VALUES (?, ?, ?, ?, ?, ?, ?)", randomBytes(6).toString("hex"), hashOf(code), squad, viewer, now, expiresAt, maxUses);
    return { code, squad, by: viewer, expiresAt, uses: 0, maxUses };
  };
}
export function inviteRecords(x: Context, squad: string): InviteRecord[] {
  return x.db
    .all<InviteRow>("SELECT * FROM invites WHERE squad = ? AND revoked = 0 AND expires_at > ? AND (max_uses = 0 OR uses < max_uses) ORDER BY at DESC", squad, Date.now())
    .map((i) => ({ id: i.id, squad, by: i.by, expiresAt: i.expires_at, uses: i.uses, maxUses: i.max_uses }));
}
export function revokeInvite(x: Context, viewer: string, b: In<"invite.revoke">): Commit<{ ok: true }> {
  only(b, ["squad", "id"]);
  const squad = mustSquad(x, b.squad);
  return () => {
    captain(x, squad, viewer);
    if (!x.db.run("UPDATE invites SET revoked = 1 WHERE id = ? AND squad = ?", String(b.id), squad)) refuse("NOT_FOUND", "There is no such invite.");
    return { ok: true };
  };
}

const MOST_FRIENDS = 500;
export function join(x: Context, viewer: string, b: In<"squad.join">): Commit<SquadServer> {
  only(b, ["squad", "code"]);
  const squad = mustSquad(x, b.squad);
  return () => {
    if (roleIn(x, squad, viewer)) return squadServer(x, squad, viewer);
    const gone = x.db.get<{ at: number }>("SELECT at FROM removed WHERE squad = ? AND who = ?", squad, viewer)?.at ?? 0;
    if (b.code !== undefined) {
      const i = working(x, b.code);
      if (i.squad !== squad) refuse("NOT_FOUND", "That invite is for another squad.");
      if (i.at <= gone) refuse("NOT_ALLOWED", "The captain removed you from this squad. Ask for a new invite.");
      x.db.run("UPDATE invites SET uses = uses + 1 WHERE id = ?", i.id);
    } else {
      if (own(x, squad).joining !== "open") refuse("NOT_ALLOWED", "This squad takes friends by invite only.");
      if (gone) refuse("NOT_ALLOWED", "The captain removed you from this squad. Ask for a new invite.");
    }
    if (x.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM friends WHERE squad = ?", squad)!.n >= MOST_FRIENDS) refuse("NOT_ALLOWED", "This squad is full.");
    x.db.run("INSERT INTO friends (squad, who, since) VALUES (?, ?, ?)", squad, viewer, Date.now());
    x.db.run("DELETE FROM removed WHERE squad = ? AND who = ?", squad, viewer);
    startReading(x, squad, viewer);
    x.bus.publish(`squad:${squad}`, { type: "member_joined", squad, who: viewer });
    return squadServer(x, squad, viewer);
  };
}

function drop(x: Context, squad: string, who: string) {
  x.db.run("DELETE FROM friends WHERE squad = ? AND who = ?", squad, who);
  x.db.run("DELETE FROM reads WHERE who = ? AND channel IN (SELECT id FROM channels WHERE squad = ?)", who, squad);
  // They are out already, so they are told on their own.
  for (const to of [`squad:${squad}`, `user:${who}`] as const) x.bus.publish(to, { type: "member_left", squad, who });
}
export function leave(x: Context, viewer: string, b: In<"squad.leave">): Commit<{ ok: true }> {
  only(b, ["squad"]);
  const squad = mustSquad(x, b.squad);
  return () => {
    const role = roleIn(x, squad, viewer);
    if (!role) return { ok: true };
    if (role !== "friend") refuse("NOT_ALLOWED", "You hold one of the vault's keys. That seat is on chain, so it can't be left here.");
    drop(x, squad, viewer);
    return { ok: true };
  };
}
export function removeFriend(x: Context, viewer: string, b: In<"friend.remove">): Commit<{ ok: true }> {
  only(b, ["squad", "who"]);
  const squad = mustSquad(x, b.squad);
  const who = account(b.who);
  return () => {
    captain(x, squad, viewer);
    const role = roleIn(x, squad, who);
    if (role && role !== "friend") refuse("NOT_ALLOWED", "They hold one of the vault's keys. That seat is on chain, so it can't be taken here.");
    if (!role) return refuse("NOT_FOUND", "They aren't in this squad.");
    drop(x, squad, who);
    x.db.run("INSERT INTO removed (squad, who, at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at", squad, who, Date.now());
    return { ok: true };
  };
}
