/**
 * The one live stream. Lasting events go into the database first, by reference ("message 12"), and are written out for
 * each reader at the moment they are sent. So a reader who lost the right to see something a second ago doesn't get
 * it, and somebody catching up after a break gets things as they are now.
 */
import type { ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import type { SocialEvent } from "@dohyo/sdk";
import type { Db } from "./db.ts";
import { refuse } from "./errors.ts";
import type { Viewer } from "./sign-in.ts";

/** Who an event is for: a channel's readers, a squad's members, one person, a fight's watchers, or everybody. */
export type Scope = `channel:${string}` | `squad:${string}` | `user:${string}` | `clash:${string}` | "all";
/** An event as it is kept. The rest is filled in for each reader. */
export type Ref =
  | { type: "message"; id: number }
  | { type: "message_deleted"; channel: string; id: number; by: "author" | "captain" }
  | { type: "reactions"; channel: string; id: number }
  | { type: "card"; channel: string; id: number }
  | { type: "post"; id: number }
  | { type: "post_changed"; id: number }
  | { type: "notice"; id: number }
  | { type: "member_joined"; squad: string; who: string }
  | { type: "bout"; clash: string }
  | Extract<SocialEvent, { type: "read" | "seen" | "squad_changed" | "member_left" | "dm_changed" }>;

export interface Conn {
  id: string;
  viewer: Viewer | null;
  ip: string;
  res: ServerResponse;
  /** Public channels this tab shows. */
  open: Set<string>;
  /** The fight this tab watches. */
  clash?: string;
}

const DAY = 24 * 3_600_000;
/** More missed events than this, and it is quicker to load everything again. */
const MOST_MISSED = 500;
const PING = 20_000;
/** A reader who doesn't keep up is cut off, and catches up when it comes back. */
const MOST_WAITING = 1_000_000;
const MOST_CONNECTIONS = { account: 12, ip: 40, all: 2_000 };

export class Bus {
  readonly conns = new Map<string, Conn>();
  private pending: { seq: number; scope: Scope; ref: Ref }[] = [];
  private readonly pinger: ReturnType<typeof setInterval>;
  constructor(
    private readonly db: Db,
    readonly rules: {
      /** Whether this connection may have events of this scope now. */
      may(scope: Scope, c: Conn): boolean;
      /** The event as this reader sees it, or null if there is nothing for them. */
      write(ref: Ref, viewer: string | null): SocialEvent | null;
      alive(key: string): boolean;
    },
  ) {
    this.pinger = setInterval(() => this.ping(), PING);
    this.pinger.unref();
  }

  /** Keeps an event and sends it to everybody it is for. Inside a transaction it waits for `flush`. */
  publish(scope: Scope, ref: Ref) {
    const seq = this.db.insert("INSERT INTO events (at, scope, event) VALUES (?, ?, ?)", Date.now(), scope, JSON.stringify(ref));
    this.pending.push({ seq, scope, ref });
  }
  flush() {
    const out = this.pending;
    this.pending = [];
    for (const { seq, scope, ref } of out) for (const c of this.conns.values()) if (this.rules.may(scope, c)) this.give(c, ref, seq);
  }
  /** Forgets what a failed action wanted to say. */
  drop() {
    this.pending = [];
  }

  /** Sends something that isn't kept: the next one replaces it. */
  flash(scope: Scope, event: SocialEvent, to: (viewer: string | null) => boolean = () => true) {
    for (const c of this.conns.values()) if (this.rules.may(scope, c) && to(c.viewer?.address ?? null)) this.write(c, event);
  }

  /** The newest event's number. It only grows, also when old events are forgotten. */
  seq(): number {
    return this.db.get<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'events'")?.seq ?? 0;
  }

  private give(c: Conn, ref: Ref, seq: number) {
    const event = this.rules.write(ref, c.viewer?.address ?? null);
    if (event) this.write(c, event, seq);
  }
  private write(c: Conn, event: SocialEvent, seq?: number) {
    c.res.write(`${seq === undefined ? "" : `id: ${seq}\n`}data: ${JSON.stringify(event)}\n\n`);
    if (c.res.writableLength > MOST_WAITING) this.close(c);
  }

  open(res: ServerResponse, q: { viewer: Viewer | null; ip: string; last: string | undefined; open: string[]; clash?: string }) {
    const all = [...this.conns.values()];
    if (all.length >= MOST_CONNECTIONS.all || all.filter((c) => c.ip === q.ip).length >= MOST_CONNECTIONS.ip) refuse("SLOW_DOWN", "Too many open connections. Close a tab and try again.", { retryAfter: 30 });
    if (q.viewer) {
      const mine = all.filter((c) => c.viewer?.address === q.viewer!.address);
      if (mine.length >= MOST_CONNECTIONS.account) this.close(mine[0]); // the oldest tab makes room
    }
    const c: Conn = { id: randomBytes(12).toString("base64url"), viewer: q.viewer, ip: q.ip, res, open: new Set(q.open), clash: q.clash };
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    });
    const seq = this.seq();
    this.write(c, { type: "hello", stream: c.id, seq, serverTime: Date.now(), signedIn: !!q.viewer });
    this.conns.set(c.id, c);
    if (q.last !== undefined) this.catchUp(c, q.last, seq);
    res.on("close", () => this.conns.delete(c.id));
  }

  private catchUp(c: Conn, last: string, newest: number) {
    const from = /^\d{1,15}$/.test(last) ? Number(last) : -1;
    if (from === newest) return;
    const oldest = this.db.get<{ seq: number | null }>("SELECT MIN(seq) AS seq FROM events")?.seq ?? newest + 1;
    const missed = from < 0 || from > newest || from < oldest - 1 ? null : this.db.all<{ seq: number; scope: Scope; event: string }>("SELECT seq, scope, event FROM events WHERE seq > ? ORDER BY seq LIMIT ?", from, 20 * MOST_MISSED);
    const mine = missed?.filter((e) => this.rules.may(e.scope, c));
    if (!missed || !mine || missed.length === 20 * MOST_MISSED || mine.length > MOST_MISSED) return this.write(c, { type: "reset" }, newest);
    for (const e of mine) this.give(c, JSON.parse(e.event) as Ref, e.seq);
  }

  look(id: string, viewer: Viewer | null, open: string[], clash?: string): boolean {
    const c = this.conns.get(id);
    if (!c || c.viewer?.address !== viewer?.address) return false;
    c.open = new Set(open);
    c.clash = clash;
    return true;
  }

  /** Ends the connections whose chat key doesn't work any more. */
  cut(why: string) {
    for (const c of [...this.conns.values()])
      if (c.viewer && !this.rules.alive(c.viewer.key)) {
        this.write(c, { type: "signed_out", why });
        this.close(c);
      }
  }

  private ping() {
    this.cut("Your session here ended. Sign in again.");
    for (const c of this.conns.values()) c.res.write(": ping\n\n");
    this.db.run("DELETE FROM events WHERE at < ?", Date.now() - DAY);
  }
  private close(c: Conn) {
    this.conns.delete(c.id);
    c.res.end();
  }

  here(address: string): Conn[] {
    return [...this.conns.values()].filter((c) => c.viewer?.address === address);
  }
  watching(clash: string): number {
    // One person with three tabs is one person; without an account, one connection is one.
    return new Set([...this.conns.values()].filter((c) => c.clash === clash).map((c) => c.viewer?.address ?? c.id)).size;
  }
  stop() {
    clearInterval(this.pinger);
    for (const c of [...this.conns.values()]) this.close(c);
  }
}
