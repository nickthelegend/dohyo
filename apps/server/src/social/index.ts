/**
 * The social server, as one piece that main.ts mounts: `if (await social.handle(req, res, path, url)) return;`
 *
 * Reads are plain GETs. Whatever changes something is a signed action on POST /social/act: the signature is checked,
 * the chain is asked if it has to be, and then everything the action does happens in one database transaction together
 * with using up its nonce. Only after that are the readers told.
 */
import "../../../../packages/sdk/src/old-names.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHmac, randomBytes } from "node:crypto";
import type { xdr } from "@stellar/stellar-sdk";
import type { ActionName, CardRef, Day, Me, Named, Presence, Signed, SocialActions, SocialEvent } from "@dohyo/sdk";
import { coachOff } from "../coach.ts";
import { ensureFunded } from "../keys.ts";
import { isLocal } from "../origins.ts";
import type { Proposal } from "../store.ts";
import { Bus, type Conn, type Ref, type Scope } from "./bus.ts";
import { checkCard, keep, writeCard } from "./cards.ts";
import * as chat from "./chat.ts";
import { account, apart, maySee, nameOf, person, presenceOf, roleIn, type Commit, type Context } from "./context.ts";
import { Db, importOld } from "./db.ts";
import * as bot from "./bot.ts";
import { Bouts } from "./bouts.ts";
import * as coach from "./coach.ts";
import { coinbase, type Prices } from "./coinbase.ts";
import { Refused, refuse } from "./errors.ts";
import { Facts, Feed } from "./facts.ts";
import { Limits, type LimitKind } from "./limits.ts";
import * as notes from "./notices.ts";
import { podium, taunt } from "./fights.ts";
import * as goals from "./goals.ts";
import * as people from "./people.ts";
import { PlayBook, type Answer } from "./play.ts";
import { Parties } from "./party.ts";
import * as posts from "./posts.ts";
import { search } from "./search.ts";
import { SignIn, allowedHomes, loadSecrets, type Secrets, type Viewer } from "./sign-in.ts";
import * as squads from "./squads.ts";

export interface SocialSetup {
  /** The database, or ":memory:". */
  db: string;
  /** The server's sign-in secrets: a file it makes on the first start, or the values themselves. */
  secrets: string | Secrets;
  /** The JSON file from before, read once. */
  old?: string;
  house?: () => Map<string, string>;
  votes?: () => Proposal[];
  /** Who is asking, for limits: their network address. */
  visitor?: (req: IncomingMessage) => string;
  /** False in tests without a network. */
  chain?: boolean;
  /** Sites that may sign people in, like DOHYO_ORIGINS. */
  origins?: string;
  /** Where the party game's prices and a fight's minutes come from: Coinbase, or a recording of it in tests. */
  prices?: Prices;
  /** The last day of Reflector's prices by coin, once they are read. */
  days?: () => ReadonlyMap<string, Day> | null;
}

type Handler<K extends ActionName> = { limit: LimitKind; do(x: Context, viewer: string, s: Signed<K>): Commit<SocialActions[K]["out"]> | Promise<Commit<SocialActions[K]["out"]>> };
type Handlers = { [K in ActionName]?: Handler<K> };

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Last-Event-ID, X-Client-Name, X-Client-Version",
  "X-Content-Type-Options": "nosniff",
};
const MOST_BODY = 32_000;

export class Social {
  readonly x: Context;
  readonly secrets: Secrets;
  private readonly timers: ReturnType<typeof setTimeout>[] = [];
  private readonly visitor: (req: IncomingMessage) => string;
  private readonly actions: Handlers;
  private readonly votes = new bot.VoteWatch();
  /** Asked in the action that is being kept right now. It goes to Claude only once that is done. */
  private question: coach.Question | null = null;
  /** The network that action came from, for the coach's limits. */
  private net: string | null = null;
  private stopped = false;
  /** What the watchers of each fight and the friends of each person were told last. */
  private readonly told = { presence: new Map<string, string>(), crowd: new Map<string, number>(), leaving: new Map<string, number>() };

  constructor(o: SocialSetup) {
    const db = new Db(o.db);
    const took = o.old ? importOld(db, o.old) : null;
    if (took) console.log(`[social] took over ${took.messages} old messages and ${took.names} names`);
    this.secrets = typeof o.secrets === "string" ? loadSecrets(o.secrets) : o.secrets;
    this.visitor = o.visitor ?? ((req) => req.socket.remoteAddress ?? "");
    const facts = new Facts(db);
    const sign = new SignIn(db, this.secrets, allowedHomes(o.origins ?? process.env.DOHYO_ORIGINS));
    const votes = o.votes ?? (() => []);
    const bus = new Bus(db, { may: (scope, c) => this.may(scope, c), write: (ref, viewer) => this.write(ref, viewer), alive: (key) => sign.alive(key) });
    this.x = { db, facts, sign, bus, limits: new Limits(), feed: o.chain === false ? null : new Feed(db, facts, () => sent(votes())), house: o.house ?? (() => new Map()), votes, play: new PlayBook(db, o.db), parties: null!, bouts: null! };
    const prices = o.prices ?? coinbase();
    this.x.parties = new Parties(this.x, prices);
    this.x.bouts = new Bouts(this.x, prices, o.days ?? (() => null), (id) => this.boutMoved(id));
    this.actions = this.handlers();
    for (const id of facts.squads.keys()) chat.openChannels(this.x, id);
    facts.onChange((c) => {
      if (c.kind === "squad") {
        chat.openChannels(this.x, c.now.id);
        if (c.before) this.seatsMoved(c.before.members.map((m) => m.address), c.now.members.map((m) => m.address), c.now.id);
        bus.publish(`squad:${c.now.id}`, { type: "squad_changed", squad: c.now.id });
      } else if (c.kind === "record") bus.publish(`squad:${c.squad}`, { type: "squad_changed", squad: c.squad });
      else if (c.kind === "clash") {
        this.x.bouts.met(c.now);
        this.cardMoved({ kind: "clash", id: c.now.id });
        // Now both sides are known, so the ring has its size.
        if (c.now.joiner && !c.before?.joiner) this.boutMoved(c.now.id);
      } else if (c.kind === "scored") this.boutMoved(c.clash);
      else if (c.kind === "royale") this.cardMoved({ kind: "royale", id: c.now.id });
      else if (c.kind === "round") for (const b of facts.betsIn(c.room, c.lockTs)) this.cardMoved({ kind: "bet", room: b.room, lockTs: b.lockTs, player: b.player });
      careful("the bot", () => bot.tell(this.x, c));
      bus.flush();
    });
  }

  /** Follows the chain, keeps presence fresh, and makes the server's half of the sign-in exist on testnet. */
  start() {
    this.x.feed?.start();
    if (this.x.feed) void this.fund();
    this.votes.look(this.x);
    careful("the coach", () => this.change(() => coach.leftOpen(this.x)));
    careful("the party games", () => this.x.parties.leftOpen());
    this.timers.push(
      setInterval(() => careful("presence", () => this.look()), 2_000),
      setInterval(() => careful("the party games", () => this.x.parties.tick()), 200),
      setInterval(() => careful("tidying up", () => (this.x.sign.tidy(), this.x.play.tidy())), 60_000),
    );
    if (this.x.feed) this.timers.push(setInterval(() => void this.lookUp(this.x.feed!), 10_000), setInterval(() => careful("the bouts", () => this.x.bouts.tick()), 1_000));
  }
  private looking = false;
  private async lookUp(feed: Feed) {
    if (this.looking) return;
    this.looking = true;
    await this.x.play.check((hash, since) => feed.fate(hash, since)).catch((e) => !this.stopped && console.error("[social] a call's fate stays open:", (e as Error).message?.slice(0, 200)));
    this.looking = false;
  }
  /** Its account only has to exist: the web-auth contract asks it for a signature, never for XLM. */
  private async fund(wait = 3_000): Promise<void> {
    try {
      await ensureFunded(this.secrets.web, 1);
      console.log("[social] sign-in ready");
    } catch (e) {
      console.error(`[social] sign-in waits for Friendbot: ${(e as Error).message.slice(0, 160)}`);
      this.timers.push(setTimeout(() => void this.fund(Math.min(60_000, wait * 2)), wait));
    }
  }
  stop() {
    this.stopped = true;
    this.x.bouts.stop();
    this.timers.forEach(clearTimeout);
    this.x.feed?.stop();
    this.x.bus.stop();
    this.x.db.close();
  }

  /* ---- who may have an event, and how it looks to them ---- */

  private may(scope: Scope, c: Conn): boolean {
    if (scope === "all") return true;
    const at = scope.indexOf(":");
    const [kind, id] = [scope.slice(0, at), scope.slice(at + 1)];
    const who = c.viewer?.address ?? null;
    if (kind === "user") return who === id;
    if (kind === "squad") return !!roleIn(this.x, id, who);
    if (kind === "clash") return c.clash === id;
    return (/^(squad|dm):/.test(id) || c.open.has(id)) && chat.mayRead(this.x, id, who);
  }

  private write(ref: Ref, viewer: string | null): SocialEvent | null {
    const x = this.x;
    switch (ref.type) {
      case "message": {
        const m = chat.row(x, ref.id);
        return m ? { type: "message", message: chat.writeMessage(x, m, viewer) } : null;
      }
      case "reactions":
        return chat.row(x, ref.id) ? { ...ref, reactions: chat.reactionsOf(x, ref.id, viewer) } : null;
      case "card": {
        const m = chat.row(x, ref.id);
        const card = m?.card && writeCard(x, JSON.parse(m.card) as CardRef);
        return card ? { ...ref, card } : null;
      }
      case "member_joined":
        return x.facts.squads.has(ref.squad) && roleIn(x, ref.squad, ref.who) ? { type: "member_joined", squad: ref.squad, member: squads.mate(x, ref.squad, ref.who, viewer) } : null;
      case "bout": {
        const c = x.facts.clashes.get(ref.clash);
        return c ? { type: "bout", bout: x.bouts.of(c) } : null;
      }
      case "notice": {
        const notice = notes.writeNotice(x, ref.id, viewer);
        return notice && { type: "notice", notice };
      }
      case "post": {
        const p = posts.postRow(x, ref.id);
        return p && !p.deleted && posts.maySeePost(x, p, viewer) ? { type: "post", post: posts.writePost(x, p, viewer) } : null;
      }
      case "post_changed": {
        const p = posts.postRow(x, ref.id);
        return p && posts.maySeePost(x, p, viewer) ? { type: "post_changed", id: p.id, ...posts.counts(x, p.id), call: posts.callOf(x, p), ...(p.deleted ? { deleted: true } : {}) } : null;
      }
      default:
        return ref;
    }
  }

  /** For whoever has the fight open. Its cards say how it was won too, but only news is worth telling them. */
  private boutMoved(id: string) {
    const c = this.x.facts.clashes.get(id);
    if (!c) return;
    this.x.bus.publish(`clash:${id}`, { type: "bout", clash: id });
    if (this.x.bouts.technique(id) && Date.now() / 1000 - c.settledAt < 600) this.cardMoved({ kind: "clash", id });
  }
  private cardMoved(ref: CardRef) {
    for (const m of this.x.db.all<{ id: number; channel: string }>("SELECT id, channel FROM messages WHERE card = ? ORDER BY id DESC LIMIT 200", keep(ref))) this.x.bus.publish(chat.scopeOf(m.channel), { type: "card", channel: m.channel, id: m.id });
    for (const p of this.x.db.all<{ id: number }>("SELECT id FROM posts WHERE call = ? ORDER BY id DESC LIMIT 200", keep(ref))) this.x.bus.publish("all", { type: "post_changed", id: p.id });
  }
  /** Seats are taken and given up on chain. A friend who takes one stops being a friend: they are more than that now. */
  private seatsMoved(before: string[], now: string[], squad: string) {
    const x = this.x;
    for (const who of now.filter((a) => !before.includes(a))) {
      x.db.run("INSERT INTO seats (squad, who, at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at", squad, who, Date.now());
      if (!x.db.run("DELETE FROM friends WHERE squad = ? AND who = ?", squad, who)) chat.startReading(x, squad, who);
      x.bus.publish(`squad:${squad}`, { type: "member_joined", squad, who });
    }
    for (const who of before.filter((a) => !now.includes(a))) for (const to of [`squad:${squad}`, `user:${who}`] as const) x.bus.publish(to, { type: "member_left", squad, who });
  }

  /** Tells friends who came, went or started a fight, and a fight's watchers how many they are. */
  private look() {
    const { x, told } = this;
    const now = Date.now();
    for (const ref of this.votes.look(x)) this.cardMoved(ref);
    x.bus.flush();
    const live = x.facts.live();
    const all = new Set([...[...x.bus.conns.values()].flatMap((c) => c.viewer?.address ?? []), ...live.flatMap((c) => [c.creator, c.joiner!]), ...told.presence.keys()]);
    for (const who of all) {
      const presence: Presence = presenceOf(x, who);
      const text = JSON.stringify(presence);
      if ((told.presence.get(who) ?? '{"state":"offline"}') === text) {
        told.leaving.delete(who);
        continue;
      }
      if (presence.state === "offline") {
        // Reloading the page isn't leaving.
        const since = told.leaving.get(who) ?? now;
        told.leaving.set(who, since);
        if (now - since < 6_000) continue;
        told.presence.delete(who);
      } else told.presence.set(who, text);
      told.leaving.delete(who);
      x.bus.flash("all", { type: "presence", who, presence }, (viewer) => !!viewer && maySee(x, viewer, who));
    }
    const watched = new Set([...[...x.bus.conns.values()].flatMap((c) => c.clash ?? []), ...told.crowd.keys()]);
    for (const clash of watched) {
      const watching = x.bus.watching(clash);
      if (told.crowd.get(clash) === watching) continue;
      if (watching) told.crowd.set(clash, watching);
      else told.crowd.delete(clash);
      x.bus.flash(`clash:${clash}`, { type: "crowd", clash, watching });
    }
  }

  /* ---- signed actions ---- */

  private handlers(): Handlers {
    const hooks: chat.Hooks = {
      card: async (ref, channel) => {
        const c = chat.parseChannel(channel);
        return keep(await checkCard(this.x, ref, c.kind === "squad" ? { squad: c.squad } : {}));
      },
      dm: (a, b, viewer) => people.letterRules(this.x, a, b, viewer),
      said: (m, viewer) => this.said(m, viewer),
    };
    return {
      "message.send": { limit: "message", do: (x, v, s) => chat.send(x, v, s, hooks) },
      "message.delete": { limit: "react", do: (x, v, s) => chat.remove(x, v, s.body) },
      "message.react": { limit: "react", do: (x, v, s) => chat.react(x, v, s) },
      "profile.edit": { limit: "other", do: (x, v, s) => people.editProfile(x, v, s.body) },
      "settings.edit": { limit: "other", do: (x, v, s) => people.editSettings(x, v, s.body) },
      "person.follow": { limit: "people", do: (x, v, s) => people.follow(x, v, s.body) },
      "follow.answer": { limit: "other", do: (x, v, s) => people.answerFollow(x, v, s.body) },
      "person.block": { limit: "other", do: (x, v, s) => people.block(x, v, s.body) },
      "person.mute": { limit: "other", do: (x, v, s) => people.mute(x, v, s.body) },
      "channel.mute": { limit: "other", do: (x, v, s) => people.muteChannel(x, v, s.body) },
      report: { limit: "report", do: (x, v, s) => people.report(x, v, s.body) },
      "dm.answer": { limit: "other", do: (x, v, s) => people.answerDm(x, v, s.body) },
      "squad.edit": { limit: "squad", do: (x, v, s) => squads.edit(x, v, s.body) },
      "channel.add": { limit: "squad", do: (x, v, s) => squads.addChannel(x, v, s.body) },
      "channel.edit": { limit: "squad", do: (x, v, s) => squads.editChannel(x, v, s.body) },
      "channel.remove": { limit: "squad", do: (x, v, s) => squads.removeChannel(x, v, s.body) },
      "friend.remove": { limit: "squad", do: (x, v, s) => squads.removeFriend(x, v, s.body) },
      "invite.make": { limit: "squad", do: (x, v, s) => squads.makeInvite(x, v, s.body) },
      "invite.revoke": { limit: "squad", do: (x, v, s) => squads.revokeInvite(x, v, s.body) },
      "squad.join": { limit: "squad", do: (x, v, s) => squads.join(x, v, s.body) },
      "squad.leave": { limit: "squad", do: (x, v, s) => squads.leave(x, v, s.body) },
      "post.send": { limit: "post", do: (x, v, s) => posts.send(x, v, s) },
      "post.like": { limit: "react", do: (x, v, s) => posts.like(x, v, s) },
      "post.delete": { limit: "react", do: (x, v, s) => posts.remove(x, v, s.body) },
      "party.open": { limit: "post", do: async (x, v, s) => x.parties.open(v, s.body) },
      "play.limits": { limit: "other", do: (x, v, s) => x.play.set(v, s.body) },
      "play.break": { limit: "other", do: (x, v, s) => x.play.rest(v, s.body) },
      "goal.done": { limit: "other", do: (x, v, s) => goals.done(x, v, s.body) },
      "taunt.throw": { limit: "taunt", do: (x, v, s) => taunt(x, v, s.body) },
      "session.end": {
        limit: "other",
        do: (x, v, s) => () => {
          x.sign.end(v, s.body.everywhere ? null : s.key);
          return { ok: true };
        },
      },
    };
  }

  private said(m: chat.MessageRow, viewer: string) {
    const x = this.x;
    if (chat.parseChannel(m.channel).kind === "squad") goals.reach(x, viewer, "say");
    const line = chat.preview(m);
    const mentions = JSON.parse(m.mentions) as string[];
    for (const who of mentions) notes.notify(x, who, "mention", { who: viewer, channel: m.channel, message: m.id, text: line });
    const to = m.reply_to ? chat.row(x, m.reply_to) : undefined;
    this.question = coach.heard(x, m, viewer, this.net);
    if (to?.by === "player" && !mentions.includes(to.author) && chat.mayRead(x, m.channel, to.author)) notes.notify(x, to.author, "reply", { who: viewer, channel: m.channel, message: m.id, text: line });
  }

  /** One signed action: checked, done once, and told to whoever it concerns. */
  async act(viewer: Viewer, s: Signed, net: string | null = null): Promise<unknown> {
    const { x } = this;
    x.sign.check(viewer, s);
    const h = this.actions[s.type] as Handler<ActionName> | undefined;
    if (!h) return refuse("BAD_INPUT", "This server can't do that yet.");
    x.limits.take(h.limit, viewer.address);
    const commit = await h.do(x, viewer.address, s);
    let out: unknown;
    this.question = null;
    this.net = net;
    try {
      out = x.db.tx(() => {
        // While testnet was asked, somebody may have signed out.
        if (!x.sign.alive(viewer.key)) refuse("KEY_EXPIRED", "You signed out here. Sign in again.");
        x.sign.spend(viewer, s);
        const r = commit();
        x.sign.remember(viewer, s, r);
        return r;
      });
    } catch (e) {
      x.bus.drop();
      throw e;
    }
    x.bus.flush();
    if (this.question) void this.ask(this.question);
    if (s.type === "session.end") x.bus.cut("You signed out.");
    return out;
  }

  private async ask(q: coach.Question) {
    try {
      const a = await coach.answer(this.x, q);
      if (!this.stopped) this.change(() => coach.reply(this.x, q.id, a));
    } catch (e) {
      console.error("[social] the coach failed:", e);
      if (!this.stopped) careful("the coach", () => this.change(() => coach.reply(this.x, q.id, { ok: false, error: "The coach broke on the server. Ask again." })));
    }
  }

  async me(viewer: string): Promise<Me> {
    const { x } = this;
    // The place to resume from is taken first: something that happens during the reads arrives again rather than never.
    const seq = x.bus.seq();
    const dms = people.dms(x, viewer);
    return {
      profile: await people.profile(x, viewer, viewer), settings: people.settingsOf(people.rowOf(x, viewer)!), squads: squads.rail(x, viewer), dms,
      requests: { dms: dms.filter((d) => d.state === "request").length, follows: people.followRequests(x, viewer).length },
      unreadNotices: notes.unreadNotices(x, viewer), blocked: people.blockedBy(x, viewer), mutedPeople: x.db.all<{ what: string }>("SELECT what FROM mutes WHERE who = ? AND instr(what, ':') = 0", viewer).map((r) => r.what), seq,
    };
  }

  /* ---- HTTP ---- */

  /** Answers anything under /social. False for everything else. */
  async handle(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<boolean> {
    if (path !== "/social" && !path.startsWith("/social/")) return false;
    try {
      if (req.method === "OPTIONS") res.writeHead(204, { ...HEADERS, "Access-Control-Max-Age": "86400" }).end();
      else {
        const out = await this.route(req, res, path.slice("/social".length) || "/", url.searchParams);
        if (out !== STREAMING) reply(res, 200, out);
      }
    } catch (e) {
      if (e instanceof Refused) reply(res, e.status, { error: e.message, code: e.code, ...e.more });
      else {
        const id = randomBytes(4).toString("hex");
        console.error(`[social] ${id} ${req.method} ${path}:`, e);
        reply(res, 500, { error: `Something broke on the server (${id}). Try again.`, code: "INTERNAL" });
      }
    }
    return true;
  }

  /** Stands for a visitor's network in what is kept, without naming it. Null for this computer. */
  private network(ip: string): string | null {
    return isLocal(ip) ? null : `net:${createHmac("sha256", this.secrets.token).update(ip).digest("hex").slice(0, 24)}`;
  }

  private viewer(req: IncomingMessage): Viewer | null {
    const h = req.headers.authorization;
    if (!h) return null;
    return this.x.sign.read(/^Bearer (.+)$/.exec(h)?.[1] ?? "");
  }

  private async route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<unknown> {
    const { x } = this;
    const ip = this.visitor(req);
    const post = req.method === "POST";
    if (!post && req.method !== "GET") return refuse("NOT_FOUND", "There is nothing here.");

    if (path === "/auth" || path === "/auth/renew") {
      x.limits.take("signin", ip);
      if (!post) return x.sign.challenge({ account: q.get("account"), home: q.get("home_domain"), chatKey: q.get("chat_key"), domain: String(req.headers.host ?? "localhost") });
      const b = await body(req);
      if (path === "/auth/renew") return x.sign.renew(b as unknown as Signed<"session.renew">);
      const { viewer, ...t } = await x.sign.answer(String(b.authorization_entries ?? ""));
      people.meet(x, viewer.address);
      return t;
    }

    const session = this.viewer(req);
    const viewer = session?.address ?? null;
    const signedIn = () => viewer ?? refuse("SIGN_IN", "Sign in first.");
    if (x.feed && !x.feed.ready && path !== "/events" && path !== "/look") return refuse("STARTING", "This server is still reading the squads and fights from testnet. Try again in a few seconds.", { retryAfter: 1 });
    if (path === "/act" && post) {
      signedIn();
      return this.act(session!, (await body(req)) as unknown as Signed, this.network(ip));
    }
    x.limits.take("read", viewer ?? ip);
    if (path === "/events" && !post) {
      const open = (q.get("open") ?? "").split(",").filter((id) => /^(room|clash|royale):\d+$/.test(id)).slice(0, 20);
      x.bus.open(res, { viewer: session, ip, last: header(req, "last-event-id"), open, clash: watched(q.get("clash") ?? undefined) });
      return STREAMING;
    }
    const fresh = async (id: unknown) => {
      if (!chat.mayRead(x, chat.parseChannel(id).id, viewer)) {
        x.limits.take("chain", viewer ?? ip);
        await chat.meetChannel(x, id);
      }
      return chat.mustRead(x, id, viewer);
    };

    if (post) {
      const b = await body(req);
      switch (path) {
        case "/look": {
          if (!Array.isArray(b.open) || b.open.length > 50) return refuse("BAD_INPUT", "Say which channels are open.");
          const open = b.open.map((id) => String(id).slice(0, 200)); // whether they may read each one is asked with every event
          // Not ok: that stream has just been replaced, as right after signing in. The new one brought its own list along.
          return { ok: x.bus.look(String(b.stream), session, open, watched(b.clash)) };
        }
        case "/typing": {
          const who = signedIn();
          const c = chat.mustRead(x, b.channel, viewer);
          if (c.kind !== "dm" || people.talking(x, c.id)) x.bus.flash(chat.scopeOf(c.id), { type: "typing", channel: c.id, who, name: nameOf(x, who) }, (to) => to !== who && !(to && apart(x, to, who)));
          return { ok: true };
        }
        case "/read": {
          const who = signedIn();
          const c = chat.mustRead(x, b.channel, viewer);
          const upTo = number(b.upTo) ?? refuse("BAD_INPUT", "Say up to which message.");
          const { unread, mentions } = this.change(() => chat.readUpTo(x, c.id, who, upTo));
          return { unread, mentions };
        }
        case "/notices/read":
          return notes.readNotices(x, signedIn(), number(b.upTo) ?? refuse("BAD_INPUT", "Say up to which one."));
        case "/people":
          if (!Array.isArray(b.addresses) || b.addresses.length > 100) return refuse("BAD_INPUT", "Ask for up to 100 people at a time.");
          return b.addresses.map((a) => person(x, account(a), viewer));
        case "/invited":
          return squads.invited(x, b.code, viewer);
        case "/coach":
          return coach.askDirect(x, viewer ?? refuse("SIGN_IN", "Sign in to ask the coach."), b, this.network(ip));
        case "/card": {
          x.limits.take("chain", viewer ?? ip);
          const ref = b.ref as { kind?: string; squad?: string } | undefined;
          const ok = await checkCard(x, ref, ref?.kind === "vote" && roleIn(x, String(ref.squad), viewer) ? { squad: ref.squad } : {});
          return writeCard(x, ok) ?? refuse("NOT_FOUND", "That isn't there any more.");
        }
      }
      const table = /^\/party\/(\d{1,15})$/.exec(path);
      if (table) return x.parties.move(table[1], signedIn(), b);
      return refuse("NOT_FOUND", "There is nothing here.");
    }

    switch (path) {
      case "/me":
        return this.me(signedIn());
      case "/limits":
        return x.play.of(signedIn());
      case "/requests":
        return people.followRequests(x, signedIn());
      case "/notices":
        return notes.notices(x, signedIn(), number(q.get("before")));
      case "/goals":
        return goals.goals(x, viewer);
      case "/podium":
        return podium(x, viewer);
      case "/posts":
        return posts.feed(x, viewer, { before: number(q.get("before")), of: q.get("of") ? account(q.get("of")) : undefined, following: q.get("following") === "true" });
      case "/name":
        return people.whyNot(x, q.get("q"), viewer);
      case "/search":
        return search(x, q.get("q"), viewer);
      case "/discover":
        return squads.discover(x, viewer);
    }
    const messages = /^\/channels\/([^/]+)\/messages$/.exec(path);
    if (messages) {
      const c = await fresh(decode(messages[1]));
      return chat.page(x, c.id, viewer, { before: number(q.get("before")), around: number(q.get("around")), limit: number(q.get("limit")) });
    }
    const table = /^\/party\/(\d{1,15})$/.exec(path);
    if (table) return x.parties.read(table[1], viewer);
    const bout = /^\/bouts\/([1-9]\d{0,11})$/.exec(path);
    if (bout) {
      if (!x.facts.clashes.has(bout[1])) x.limits.take("chain", viewer ?? ip);
      return x.bouts.of(x.facts.clashes.get(bout[1]) ?? (await x.feed?.clash(bout[1])) ?? refuse("NOT_FOUND", "There is no such fight."));
    }
    const proof = /^\/messages\/(\d{1,15})\/proof$/.exec(path);
    if (proof) return chat.proofOf(x, Number(proof[1]), viewer);
    const aPost = /^\/posts\/(\d{1,15})$/.exec(path);
    if (aPost) return posts.thread(x, Number(aPost[1]), viewer);
    const someone = /^\/people\/([A-Z2-7]{56})(\/followers|\/following)?$/.exec(path);
    if (someone) {
      const who = account(someone[1]);
      if (someone[2]) return someone[2] === "/followers" ? people.followers(x, who, viewer) : people.following(x, who, viewer);
      x.limits.take("chain", viewer ?? ip);
      return people.profile(x, who, viewer);
    }
    const squad = /^\/squads\/(\d{1,12})(\/members|\/invites)?$/.exec(path);
    if (squad) {
      if (!x.facts.squads.has(squad[1]) && x.feed) {
        x.limits.take("chain", viewer ?? ip);
        await x.feed.squad(squad[1]);
      }
      const id = squads.mustSquad(x, squad[1]);
      if (squad[2] === "/members") return squads.mates(x, id, viewer);
      if (squad[2] === "/invites") return roleIn(x, id, viewer) === "captain" ? squads.inviteRecords(x, id) : refuse("NOT_ALLOWED", "Only the captain sees the invites.");
      return squads.squadServer(x, id, viewer);
    }
    return refuse("NOT_FOUND", "There is nothing here.");
  }

  /** Why the coach is off, or null when it is on. */
  coachOff(): string | null {
    return coachOff();
  }

  /** Who is calling a route outside /social, by the same sign-in. Null if nobody has signed in. */
  caller(req: IncomingMessage): string | null {
    return this.viewer(req)?.address ?? null;
  }
  /** The same where only a signed-in player may go on, and not too fast. */
  mustBe(req: IncomingMessage): string {
    const who = this.caller(req) ?? refuse("SIGN_IN", "Sign in first.");
    this.x.limits.take("squad", who);
    return who;
  }

  /** The name an account signed for, or has on chain. Empty if it has none. */
  nameOf(address: string): string {
    return nameOf(this.x, address);
  }

  /** Asked by the relay before it pays for a call: may this app start what it starts? */
  plays(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Answer {
    return this.x.play.start(func, auth);
  }

  /** Told by the relay about a name that a passkey signed for together with a transaction, once that has used the signature up. */
  named(address: string, n: Named, hash: string) {
    try {
      this.change(() => people.named(this.x, address, n, hash));
    } catch (e) {
      // The transaction is through and paid for, so this mustn't make it look failed. The page asks what the account is called now.
      if (e instanceof Refused) console.log(`[social] ${address} stays without a name: ${e.message}`);
      else console.error(`[social] the name of ${address} couldn't be kept:`, e);
    }
  }

  /** Runs a change that isn't a signed action, and tells its readers. */
  private change<T>(fn: () => T): T {
    const out = this.x.db.tx(fn);
    this.x.bus.flush();
    return out;
  }
}

/** Fights run in this process too, so nothing that breaks here on its own may end it. */
function careful(what: string, fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error(`[social] ${what} failed:`, e);
  }
}

/** What answers when the chat's data can't be opened. Fights go on. Nobody may speak unsigned meanwhile. */
class Closed {
  private readonly play: PlayBook;
  constructor(why: unknown, dbFile: string) {
    console.error("[social] Chat is off, because its data can't be opened. Everything else runs.", why);
    this.play = new PlayBook(null, dbFile);
  }
  async handle(_req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== "/social" && !path.startsWith("/social/")) return false;
    reply(res, 503, { error: "Chat is off: this server can't open its chat data. Fights work as usual.", code: "SETUP_REQUIRED" });
    return true;
  }
  caller(): null {
    return null;
  }
  mustBe(): string {
    return refuse("SETUP_REQUIRED", "This server can't open its sign-in data, so it can't tell who you are. A squad's votes have to wait. Your own fights work as usual.");
  }
  nameOf(): string {
    return "";
  }
  plays(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Answer {
    return this.play.start(func, auth);
  }
  /** There is nowhere to keep it. The page offers it again with the next signature. */
  named() {}
  /** What it spends couldn't be counted. */
  coachOff(): string {
    return "Setup required: the server can't open the data where the coach's spending is counted.";
  }
  start() {}
  stop() {}
}
/** The social server, or its closed sign. */
export function openSocial(o: SocialSetup): Social | Closed {
  try {
    return new Social(o);
  } catch (e) {
    return new Closed(e, o.db);
  }
}

/** The votes that went out, for the feed to look up what they moved. */
const sent = (votes: Proposal[]) => votes.flatMap((v) => (v.status === "submitted" && v.hash ? [{ squad: v.squad, hash: v.hash, at: v.createdAt }] : []));
const STREAMING = Symbol("the response is a stream");
const header = (req: IncomingMessage, name: string) => (Array.isArray(req.headers[name]) ? req.headers[name][0] : (req.headers[name] as string | undefined));
const number = (v: unknown): number | undefined => {
  const n = typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : v;
  return Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : undefined;
};
const watched = (v: unknown): string | undefined => (typeof v === "string" && /^[1-9]\d{0,11}$/.test(v) ? v : undefined);
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return refuse("BAD_INPUT", "There is no such channel.");
  }
}

function reply(res: ServerResponse, status: number, out: unknown) {
  if (res.headersSent) return void res.end();
  res.writeHead(status, { ...HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(out));
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MOST_BODY) refuse("BAD_INPUT", "That is too big.");
    parts.push(c as Buffer);
  }
  try {
    const v: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // said below
  }
  return refuse("BAD_INPUT", "The request isn't readable.");
}
