/** The calls feed: short posts that carry a real fight or bet of their author, read from the chain. */
import { SOCIAL_LIMITS, type BetCard, type CardRef, type ClashCard, type Post, type PostPage, type Signed, type SocialActions } from "@dohyo/sdk";
import { checkCard, keep, writeCard } from "./cards.ts";
import { apart, blocks, count, knows, mutes, only, person, text, yes, type Commit, type Context } from "./context.ts";
import { refuse } from "./errors.ts";
import { notify } from "./notices.ts";

type In<K extends keyof SocialActions> = SocialActions[K]["in"];
interface Row {
  id: number;
  author: string;
  at: number;
  text: string;
  call: string | null;
  parent: number | null;
  deleted: number;
}
export const postRow = (x: Context, id: number) => x.db.get<Row>("SELECT * FROM posts WHERE id = ?", id);

const n = (x: Context, sql: string, id: number) => x.db.get<{ n: number }>(sql, id)!.n;
export function callOf(x: Context, p: Pick<Row, "call" | "deleted">): Post["call"] {
  const card = p.call && !p.deleted ? writeCard(x, JSON.parse(p.call) as CardRef) : undefined;
  return card && (card.kind === "clash" || card.kind === "bet") ? (card as (ClashCard | BetCard) & { checkedAt: number }) : null;
}
export const counts = (x: Context, id: number) => ({ likes: n(x, "SELECT COUNT(*) AS n FROM likes WHERE post = ?", id), replies: n(x, "SELECT COUNT(*) AS n FROM posts WHERE parent = ? AND deleted = 0", id) });

/** Whether somebody may see a post: its author's profile is open to them, and nobody blocked anybody. */
export const maySeePost = (x: Context, p: Row, viewer: string | null) => knows(x, viewer, p.author) && !(viewer && blocks(x, viewer, p.author));

export function writePost(x: Context, p: Row, viewer: string | null): Post {
  return {
    id: p.id, author: person(x, p.author, viewer), at: p.at, text: p.deleted ? "" : p.text, call: callOf(x, p), parent: p.parent, ...counts(x, p.id),
    liked: !!viewer && !!x.db.get("SELECT 1 FROM likes WHERE post = ? AND who = ?", p.id, viewer), ...(p.deleted ? { deleted: true } : {}),
  };
}

const PAGE = 30;
export function feed(x: Context, viewer: string | null, q: { before?: number; of?: string; following?: boolean }): PostPage {
  if (q.of && !knows(x, viewer, q.of)) refuse("NOT_ALLOWED", "This profile is private.");
  const out: Post[] = [];
  // Whom a reader may see depends on both sides, so rows are read in steps until a page is full.
  for (let before = q.before ?? Number.MAX_SAFE_INTEGER; ; ) {
    const rows = q.of
      ? x.db.all<Row>("SELECT * FROM posts WHERE parent IS NULL AND deleted = 0 AND id < ? AND author = ? ORDER BY id DESC LIMIT 100", before, q.of)
      : q.following
        ? x.db.all<Row>("SELECT * FROM posts WHERE parent IS NULL AND deleted = 0 AND id < ? AND (author = ? OR author IN (SELECT whom FROM follows WHERE who = ? AND state = 'following')) ORDER BY id DESC LIMIT 100", before, viewer ?? "", viewer ?? "")
        : x.db.all<Row>("SELECT * FROM posts WHERE parent IS NULL AND deleted = 0 AND id < ? ORDER BY id DESC LIMIT 100", before);
    for (const p of rows) {
      before = p.id;
      if (!maySeePost(x, p, viewer) || (viewer && !q.of && mutes(x, viewer, p.author))) continue;
      if (out.length === PAGE) return { posts: out, more: true };
      out.push(writePost(x, p, viewer));
    }
    if (rows.length < 100) return { posts: out, more: false };
  }
}
export function thread(x: Context, id: number, viewer: string | null): { post: Post; replies: Post[] } {
  const p = postRow(x, id);
  if (!p || !maySeePost(x, p, viewer)) return refuse("NOT_FOUND", "That post isn't here.");
  const replies = x.db.all<Row>("SELECT * FROM posts WHERE parent = ? AND deleted = 0 ORDER BY id LIMIT 200", id).filter((r) => maySeePost(x, r, viewer));
  return { post: writePost(x, p, viewer), replies: replies.map((r) => writePost(x, r, viewer)) };
}

/* ------------------------------------------------ actions */

const moved = (x: Context, id: number) => x.bus.publish("all", { type: "post_changed", id });

export async function send(x: Context, viewer: string, s: Signed<"post.send">): Promise<Commit<Post>> {
  const b = s.body;
  only(b, ["text", "call", "parent"]);
  const said = text(b.text, SOCIAL_LIMITS.post, "A call");
  const parent = b.parent === undefined ? null : count(b.parent, "A post");
  if (!said && !b.call) refuse("BAD_INPUT", "Write something first.");
  if (parent && b.call) refuse("BAD_INPUT", "An answer can't carry a call of its own.");
  // The call has to be theirs: a side in that fight, or their own bet.
  let call: string | null = null;
  if (b.call) {
    const ref = await checkCard(x, b.call, {});
    const c = ref.kind === "clash" ? x.facts.clashes.get(ref.id) : undefined;
    const theirs = ref.kind === "bet" ? ref.player === viewer : c && (c.creator === viewer || c.joiner === viewer);
    if (!theirs) refuse("NOT_ALLOWED", "You can only post your own fights and bets.");
    call = keep(ref);
  }
  return () => {
    const p = parent ? postRow(x, parent) : undefined;
    if (parent) {
      if (!p || p.deleted || !maySeePost(x, p, viewer)) return refuse("NOT_FOUND", "The post you answer isn't here.");
      if (apart(x, viewer, p.author)) return refuse("BLOCKED", "You can't answer that.");
      if (p.parent) return refuse("BAD_INPUT", "Answer the first post, not an answer.");
    }
    const id = x.db.insert("INSERT INTO posts (author, at, text, call, parent, proof) VALUES (?, ?, ?, ?, ?, ?)", viewer, Date.now(), said, call, parent, JSON.stringify(s));
    x.bus.publish("all", { type: "post", id });
    if (p) {
      moved(x, p.id);
      notify(x, p.author, "reply", { who: viewer, post: p.id, text: Array.from(said).slice(0, 90).join("") });
    }
    return writePost(x, postRow(x, id)!, viewer);
  };
}

export function like(x: Context, viewer: string, s: Signed<"post.like">): Commit<{ likes: number }> {
  only(s.body, ["id", "on"]);
  const id = count(s.body.id, "A post");
  const on = yes(s.body.on);
  return () => {
    const p = postRow(x, id);
    if (!p || p.deleted || !maySeePost(x, p, viewer)) return refuse("NOT_FOUND", "That post isn't here.");
    const changed = on
      ? x.db.run("INSERT INTO likes (post, who, at, proof) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", id, viewer, Date.now(), JSON.stringify(s))
      : x.db.run("DELETE FROM likes WHERE post = ? AND who = ?", id, viewer);
    if (changed) {
      moved(x, id);
      if (on) notify(x, p.author, "like", { who: viewer, post: id, text: Array.from(p.text).slice(0, 90).join("") }, `like:${id}:${viewer}`);
    }
    return { likes: counts(x, id).likes };
  };
}

export function remove(x: Context, viewer: string, b: In<"post.delete">): Commit<{ ok: true }> {
  only(b, ["id"]);
  const id = count(b.id, "A post");
  return () => {
    const p = postRow(x, id);
    if (!p || p.author !== viewer) return refuse("NOT_FOUND", "That post isn't yours.");
    if (p.deleted) return { ok: true };
    x.db.run("UPDATE posts SET deleted = 1, text = '', call = NULL, proof = '' WHERE id = ?", id);
    x.db.run("DELETE FROM likes WHERE post = ?", id);
    moved(x, id);
    if (p.parent) moved(x, p.parent);
    return { ok: true };
  };
}
