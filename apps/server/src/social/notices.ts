/** Notifications. Only for people who have signed in here, and never from somebody they blocked or muted. */
import type { Notice, NoticeKind } from "@dohyo/sdk";
import { blocks, mutes, person, type Context } from "./context.ts";

interface NoticeRow {
  id: number;
  owner: string;
  kind: NoticeKind;
  at: number;
  read: number;
  who: string | null;
  channel: string | null;
  message: number | null;
  clash: string | null;
  squad: string | null;
  post: number | null;
  text: string;
}
export type About = Partial<Pick<Notice, "channel" | "message" | "clash" | "squad" | "post">> & { who?: string; text?: string };

/** `once` names what must not be told twice, like a second follow from the same person. */
export function notify(x: Context, owner: string, kind: NoticeKind, about: About, once?: string) {
  if (about.who === owner) return;
  const p = x.db.get<{ notify: string }>("SELECT notify FROM people WHERE address = ?", owner);
  if (!p || (JSON.parse(p.notify) as Record<string, boolean>)[kind] === false) return;
  if (about.who && (blocks(x, owner, about.who) || mutes(x, owner, about.who))) return;
  if (about.channel && mutes(x, owner, about.channel)) return;
  const id = x.db.insert(
    "INSERT INTO notices (owner, kind, at, who, channel, message, clash, squad, post, text, once) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    owner, kind, Date.now(), about.who ?? null, about.channel ?? null, about.message ?? null, about.clash ?? null, about.squad ?? null, about.post ?? null, about.text ?? "", once ?? null,
  );
  if (x.db.get("SELECT 1 FROM notices WHERE id = ? AND owner = ? AND kind = ? AND once IS ?", id, owner, kind, once ?? null)) x.bus.publish(`user:${owner}`, { type: "notice", id });
}

function write(x: Context, n: NoticeRow): Notice {
  return {
    id: n.id, kind: n.kind, at: n.at, read: !!n.read, text: n.text,
    ...(n.who ? { who: person(x, n.who, null) } : {}), ...(n.channel ? { channel: n.channel } : {}), ...(n.message ? { message: n.message } : {}),
    ...(n.clash ? { clash: n.clash } : {}), ...(n.squad ? { squad: n.squad } : {}), ...(n.post ? { post: n.post } : {}),
  };
}
export function writeNotice(x: Context, id: number, viewer: string | null): Notice | null {
  const n = x.db.get<NoticeRow>("SELECT * FROM notices WHERE id = ?", id);
  return n && n.owner === viewer ? write(x, n) : null;
}
const PAGE = 40;
export function notices(x: Context, owner: string, before = Number.MAX_SAFE_INTEGER) {
  const rows = x.db.all<NoticeRow>("SELECT * FROM notices WHERE owner = ? AND id < ? ORDER BY id DESC LIMIT ?", owner, before, PAGE + 1);
  return { notices: rows.slice(0, PAGE).map((n) => write(x, n)), more: rows.length > PAGE };
}
export const unreadNotices = (x: Context, owner: string) => x.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM notices WHERE owner = ? AND read = 0", owner)!.n;
export function readNotices(x: Context, owner: string, upTo: number) {
  x.db.run("UPDATE notices SET read = 1 WHERE owner = ? AND id <= ? AND read = 0", owner, upTo);
  return { unread: unreadNotices(x, owner) };
}
