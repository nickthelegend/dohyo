/**
 * The social server as the app sees it: who you are there, your squads and DMs, the messages of every channel that is
 * open, and who is around. One store and one live connection for the whole page. Nothing here is made up: what the
 * server hasn't said isn't shown.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { type Bout, SocialError, type Channel, type Dm, type Me, type Party, type Person, type Presence, type SocialActions, type SocialEvent, type SocialMessage, type SquadMate, type SquadServer } from "@agon/sdk";
import { feel } from "./feel";
import { noteName, unsigned } from "./names";
import { social } from "./social-client";
import { useWallet } from "./wallet";

export { social };

/** A message on screen. One of yours that is still on its way has a negative id. */
export type Shown = SocialMessage & { sending?: boolean; failed?: string; retry?: () => void };
export interface Thread {
  messages: Shown[];
  before: boolean;
  after: boolean;
  loading: boolean;
  error?: string;
  /** Where "New" goes: the last message read when the channel was opened. */
  mark: number;
}
/** A sticker in the air over a live fight. `side`: the thrower's corner, or null for somebody watching. */
export interface Taunt {
  key: number;
  name: string;
  side: 0 | 1 | null;
  sticker: string;
}
/** "none": no account. "locked": an account whose passkey hasn't approved a chat key in this browser. */
export type Standing = "none" | "locked" | "loading" | "ready";

/** A game server without the social part answers "not found" to all of it. */
const says = (e: unknown) => (e instanceof SocialError && e.status === 404 && e.message === "not found" ? "The chat is off on this server." : e instanceof Error ? e.message : String(e));
const none: Thread = { messages: [], before: false, after: false, loading: true, mark: 0 };
const TYPING_MS = 6_000;

class Store {
  standing: Standing = "none";
  /** False while it isn't known yet whether this browser has a chat key. */
  settled = false;
  error: string | null = null;
  /** The server was just set up and reads testnet for the first time. What was asked for comes when it's done. */
  starting = false;
  link: "connecting" | "live" | "waiting" = "connecting";
  me: Me | null = null;
  threads = new Map<string, Thread>();
  squads = new Map<string, SquadServer>();
  mates = new Map<string, SquadMate[]>();
  presence = new Map<string, Presence>();
  typing = new Map<string, { who: string; name: string; until: number }[]>();
  /** Tables of the party game this browser looks at, as last heard. */
  tables = new Map<string, Party>();
  /** How far the server's clock is ahead of this one, in ms. */
  skew = 0;
  /** Counts connections: whatever the stream doesn't keep has to be read again after each. */
  hellos = 0;
  /** The fight on screen, and the stickers over it. */
  taunts: Taunt[] = [];
  private fight: string | undefined;
  account: string | null = null;
  private stop: (() => void) | null = null;
  private turn = 0;
  private temp = 0;
  /** Channels on screen, by how many parts of the page show them. */
  private shown = new Map<string, number>();
  private version = 0;
  private readonly subs = new Set<() => void>();
  readonly subscribe = (f: () => void) => (this.subs.add(f), () => void this.subs.delete(f));
  readonly snapshot = () => this.version;
  /** Whoever shows calls hears of each new one, and of every change to one. */
  private readonly posts = new Set<(e: Extract<SocialEvent, { type: "post" | "post_changed" }>) => void>();
  readonly onPost = (f: (e: Extract<SocialEvent, { type: "post" | "post_changed" }>) => void) => (this.posts.add(f), () => void this.posts.delete(f));
  /** Whoever shows news hears of each new notification, and of each letter from somebody. */
  private readonly news = new Set<(e: Extract<SocialEvent, { type: "notice" | "message" }>) => void>();
  readonly onNews = (f: (e: Extract<SocialEvent, { type: "notice" | "message" }>) => void) => (this.news.add(f), () => void this.news.delete(f));
  /** The ring hears how big it is and how the fight in it was won. */
  private readonly bouts = new Set<(b: Bout) => void>();
  readonly onBout = (f: (b: Bout) => void) => (this.bouts.add(f), () => void this.bouts.delete(f));
  /** Whether a part of the page shows this channel. */
  showing(id: string) {
    return this.shown.has(id);
  }
  constructor() {
    social.onStarting = (yes) => ((this.starting = yes), this.changed());
  }
  private changed() {
    this.version++;
    for (const f of this.subs) f();
  }

  /* ---- session ---- */

  /** Follows the wallet's account: picks up a session this browser has, or waits for a passkey approval. */
  async use(account: string | null) {
    if (account === this.account && this.stop) return;
    const left = this.account && this.account !== account;
    this.account = account;
    this.reset();
    this.settled = false;
    // Whoever signs out of the app leaves no chat key behind, not in this browser and not on the server.
    if (left) await social.signOut().catch(() => undefined);
    if (account !== this.account) return;
    if (account && (await social.restore(account).catch(() => false))) return this.load();
    if (account !== this.account) return;
    this.settled = true;
    this.standing = account ? "locked" : "none";
    this.connect();
    this.changed();
    for (const id of this.shown.keys()) void this.open(id);
  }
  private reset() {
    this.stop?.();
    this.stop = null;
    this.turn++;
    this.me = null;
    this.error = null;
    this.threads.clear();
    this.squads.clear();
    this.mates.clear();
    this.typing.clear();
  }
  async signIn(sign: (entry: string, expiration: number) => Promise<string>) {
    if (!this.account) throw new Error("Make your account first.");
    await social.signIn(this.account, sign);
    this.reset();
    await this.load();
  }
  async signOut(everywhere = false) {
    await social.signOut(everywhere).catch(() => undefined);
    const a = this.account;
    this.account = null;
    await this.use(a);
  }
  /** Everything after sign-in: yourself first, then the stream from where that read ended. */
  async load() {
    const turn = this.turn;
    this.standing = "loading";
    this.error = null;
    this.changed();
    try {
      const me = await social.me();
      if (turn !== this.turn) return;
      this.me = me;
      this.standing = "ready";
      this.settled = true;
      this.connect(me.seq);
      // The name picked with the account goes out with the first signature that can carry it.
      const { address, name } = me.profile;
      for (const d of me.dms) if (d.with.name) noteName(d.with.address, d.with.name, d.with.picture);
      for (const p of me.blocked) if (p.name) noteName(p.address, p.name, p.picture);
      if (name) noteName(address, name, me.profile.picture);
      else if (unsigned(address)) await this.rename(unsigned(address)).catch((e: unknown) => (this.nameless = says(e)));
    } catch (e) {
      if (turn !== this.turn) return;
      if (e instanceof SocialError && (e.code === "KEY_EXPIRED" || e.code === "SIGN_IN")) {
        this.standing = "locked";
        this.settled = true;
        this.connect();
      } else this.error = says(e);
    }
    this.changed();
    for (const id of this.shown.keys()) void this.open(id);
  }
  /** Why the name you picked isn't public, if the server refused it. */
  nameless: string | null = null;
  rename(name: string) {
    return this.edit({ name });
  }
  /** Your name, picture or a few words about you. */
  async edit(what: SocialActions["profile.edit"]["in"]) {
    const p = await social.act("profile.edit", what);
    noteName(p.address, p.name, p.picture);
    if (what.name) this.nameless = null;
    if (this.me) this.me = { ...this.me, profile: p };
    this.changed();
  }
  async settle(what: SocialActions["settings.edit"]["in"]) {
    const settings = await social.act("settings.edit", what);
    if (this.me) this.me = { ...this.me, settings };
    this.changed();
  }
  /** Everything up to this notification has been seen. */
  async noticed(upTo: number) {
    const { unread } = await social.readNotices(upTo);
    if (this.me) this.me = { ...this.me, unreadNotices: unread };
    this.changed();
  }
  /** Reads your squads and DMs again, for something the stream doesn't carry whole. */
  async again() {
    this.me = await social.me();
    this.changed();
  }
  private connect(since?: number) {
    this.stop?.();
    this.stop = social.listen({ onEvent: (e) => this.on(e), onState: (s) => ((this.link = s), this.changed()) }, since);
  }

  /* ---- channels ---- */

  channel(id: string): Channel | Dm | undefined {
    if (id.startsWith("dm:")) return this.me?.dms.find((d) => d.id === id);
    return this.squads.get(id.split(":")[1])?.channels.find((c) => c.id === id);
  }
  thread(id: string): Thread {
    return this.threads.get(id) ?? none;
  }
  private set(id: string, t: Partial<Thread>) {
    this.threads.set(id, { ...this.thread(id), ...t });
    this.changed();
  }
  /** A part of the page shows this channel. Returns what to call when it no longer does. */
  show(id: string) {
    this.shown.set(id, (this.shown.get(id) ?? 0) + 1);
    this.look();
    void this.open(id);
    return () => {
      const n = this.shown.get(id)! - 1;
      if (n) this.shown.set(id, n);
      else this.shown.delete(id);
      this.look();
    };
  }
  private look() {
    void social.look([...this.shown.keys()], this.fight).catch(() => undefined);
  }
  /** This page shows a fight: its stickers come in, and friends see that you're watching. */
  watch(clash: string) {
    this.fight = clash;
    this.taunts = [];
    this.look();
    return () => {
      if (this.fight !== clash) return;
      this.fight = undefined;
      this.taunts = [];
      this.look();
    };
  }
  async open(id: string) {
    const turn = this.turn;
    this.set(id, { loading: true, error: undefined });
    try {
      const p = await social.messages(id);
      if (turn !== this.turn) return;
      this.set(id, { ...p, messages: [...p.messages, ...this.thread(id).messages.filter((m) => m.id < 0)], loading: false, mark: this.channel(id)?.lastRead ?? p.messages.at(-1)?.id ?? 0 });
    } catch (e) {
      if (turn === this.turn) this.set(id, { loading: false, error: says(e) });
    }
  }
  async older(id: string) {
    const t = this.thread(id);
    const first = t.messages.find((m) => m.id > 0);
    if (t.loading || !t.before || !first) return;
    this.set(id, { loading: true });
    try {
      const p = await social.messages(id, { before: first.id });
      const now = this.thread(id);
      this.set(id, { messages: [...p.messages, ...now.messages], before: p.before, loading: false });
    } catch (e) {
      this.set(id, { loading: false, error: says(e) });
    }
  }
  /** Loads the part of a channel around one message, for a reply that quotes something old. */
  async around(id: string, message: number) {
    if (this.thread(id).messages.some((m) => m.id === message)) return;
    const p = await social.messages(id, { around: message });
    this.set(id, { ...p, loading: false });
  }

  /** Shows your message at once, then swaps in what the server made of it. */
  async say(channel: string, m: Omit<SocialActions["message.send"]["in"], "channel">, reply?: SocialMessage) {
    const me = this.me?.profile;
    if (!me) throw new Error("Open your chat first.");
    const id = -++this.temp;
    const mine: Shown = {
      id, channel, by: "player", author: me.address, name: me.name, picture: me.picture, at: Date.now(), text: m.text ?? "", sticker: m.sticker, mentions: m.mentions ?? [], reactions: [], signed: true, sending: true,
      reply: reply && { id: reply.id, author: reply.author, name: reply.name, preview: reply.text || (reply.sticker ? "Sticker" : "Card") },
    };
    if (this.thread(channel).after) await this.open(channel);
    this.set(channel, { messages: [...this.thread(channel).messages, mine] });
    const swap = (to: Shown | null) => this.set(channel, { messages: this.thread(channel).messages.flatMap((x) => (x.id === id ? (to ? [to] : []) : [x])) });
    try {
      const sent = await social.say(channel, m);
      // The stream may have been quicker.
      swap(this.thread(channel).messages.some((x) => x.id === sent.id) ? null : sent);
    } catch (e) {
      swap({ ...mine, sending: false, failed: says(e), retry: () => (swap(null), void this.say(channel, m, reply).catch(() => undefined)) });
      throw e;
    }
  }
  /** Marks what is on screen as read. */
  read(id: string) {
    const c = this.channel(id);
    const last = this.thread(id).messages.filter((m) => m.id > 0).at(-1)?.id ?? 0;
    if (!c || this.standing !== "ready" || last <= c.lastRead) return;
    this.marks(id, { lastRead: last, unread: 0, mentions: 0 });
    void social.read(id, last).catch(() => undefined);
  }
  private marks(id: string, m: Partial<Channel>) {
    const [kind, squad] = id.split(":");
    if (kind === "dm" && this.me) this.me = { ...this.me, dms: this.me.dms.map((d) => (d.id === id ? { ...d, ...m, kind: "dm" as const } : d)) };
    const s = kind === "squad" ? this.squads.get(squad) : undefined;
    if (s) {
      const channels = s.channels.map((c) => (c.id === id ? { ...c, ...m } : c));
      this.squads.set(squad, { ...s, channels });
      const sum = (k: "unread" | "mentions") => channels.reduce((n, c) => n + (c.muted ? 0 : c[k]), 0);
      if (this.me) this.me = { ...this.me, squads: this.me.squads.map((r) => (r.id === squad ? { ...r, unread: sum("unread"), mentions: sum("mentions") } : r)) };
    }
    this.changed();
  }

  /* ---- squads ---- */

  async loadSquad(id: string) {
    const turn = this.turn;
    const [s, mates] = await Promise.all([social.squad(id), social.members(id)]);
    // Asked as a stranger, answered after your chat opened: that answer would show you out of your own channel.
    if (turn !== this.turn) return;
    this.squads.set(id, s);
    this.mates.set(id, mates);
    for (const p of mates) if (p.name) noteName(p.address, p.name, p.picture);
    for (const p of mates) if (p.presence) this.presence.set(p.address, p.presence);
    this.changed();
  }

  /* ---- what the stream says ---- */

  private patch(channel: string, id: number, f: (m: Shown) => Shown) {
    const t = this.threads.get(channel);
    if (t) this.set(channel, { messages: t.messages.map((m) => (m.id === id ? f(m) : m)) });
  }
  /** A table as the server says it is. Your own line is only in the answer to you, so it stays until the next round. */
  readonly seat = (p: Party) => {
    const was = this.tables.get(p.id)?.rounds.at(-1);
    const r = p.rounds.at(-1);
    if (r && was?.n === r.n && was.mine && !r.mine) r.mine = was.mine;
    this.tables.set(p.id, p);
    this.changed();
    return p;
  };
  private on(e: SocialEvent) {
    switch (e.type) {
      case "hello":
        this.skew = e.serverTime - Date.now();
        this.hellos++;
        return this.changed();
      case "party":
        if (this.tables.has(e.party.id)) this.seat(e.party);
        return;
      case "reset":
        return void this.load();
      case "signed_out": {
        this.reset();
        this.standing = this.account ? "locked" : "none";
        this.connect();
        return this.changed();
      }
      case "message": {
        const { message: m } = e;
        if (m.by === "player") noteName(m.author, m.name, m.picture);
        const t = this.threads.get(m.channel);
        if (t && !t.after && !t.loading && !t.messages.some((x) => x.id === m.id)) {
          const mine = m.author && m.author === this.me?.profile.address;
          // Yours, seen on the stream before the answer to it: the waiting copy makes room.
          const wait = mine ? t.messages.find((x) => x.sending && x.text === m.text && x.sticker === m.sticker) : undefined;
          this.set(m.channel, { messages: [...t.messages.filter((x) => x !== wait), m].sort((a, b) => Number(a.id < 0) - Number(b.id < 0) || a.id - b.id) });
        }
        const typing = this.typing.get(m.channel);
        if (typing) this.typing.set(m.channel, typing.filter((x) => x.who !== m.author));
        const c = this.channel(m.channel);
        if (c) {
          const mine = m.author === this.me?.profile.address;
          this.marks(m.channel, {
            last: { id: m.id, at: m.at, author: m.author, name: m.name, preview: m.text || (m.sticker ? "Sticker" : "Card") },
            ...(mine ? { lastRead: m.id } : { unread: c.unread + 1, mentions: c.mentions + Number(m.mentions.includes(this.me?.profile.address ?? "-")) }),
          });
        } else if (m.channel.startsWith("squad:") && this.me) {
          // A squad whose channels aren't loaded: only its badge on the rail.
          const id = m.channel.split(":")[1];
          this.me = { ...this.me, squads: this.me.squads.map((r) => (r.id === id ? { ...r, unread: r.unread + 1 } : r)) };
        }
        for (const f of this.news) f(e);
        return this.changed();
      }
      case "message_deleted":
        return this.patch(e.channel, e.id, (m) => ({ ...m, deleted: e.by, text: "", sticker: undefined, card: undefined, reactions: [] }));
      case "reactions":
        return this.patch(e.channel, e.id, (m) => ({ ...m, reactions: e.reactions }));
      case "card":
        return this.patch(e.channel, e.id, (m) => ({ ...m, card: e.card }));
      case "read":
        return this.marks(e.channel, { lastRead: e.lastRead, unread: e.unread, mentions: e.mentions });
      case "seen":
        if (this.me) this.me = { ...this.me, dms: this.me.dms.map((d) => (d.id === e.channel ? { ...d, seenUpTo: e.upTo } : d)) };
        return this.changed();
      case "typing": {
        const rest = (this.typing.get(e.channel) ?? []).filter((x) => x.who !== e.who && x.until > Date.now());
        this.typing.set(e.channel, [...rest, { who: e.who, name: e.name, until: Date.now() + TYPING_MS }]);
        setTimeout(() => this.changed(), TYPING_MS + 50);
        return this.changed();
      }
      case "presence":
        this.presence.set(e.who, e.presence);
        return this.changed();
      case "squad_changed":
        if (this.squads.has(e.squad)) void this.loadSquad(e.squad).catch(() => undefined);
        return;
      case "member_joined":
        this.mates.set(e.squad, [...(this.mates.get(e.squad) ?? []).filter((x) => x.address !== e.member.address), e.member]);
        return this.changed();
      case "member_left":
        this.mates.set(e.squad, (this.mates.get(e.squad) ?? []).filter((x) => x.address !== e.who));
        if (e.who === this.account && this.me) this.me = { ...this.me, squads: this.me.squads.filter((s) => s.id !== e.squad) };
        return this.changed();
      case "dm_changed":
        if (this.me) void this.again().catch(() => undefined);
        return;
      case "notice":
        if (this.me) {
          const { kind } = e.notice;
          this.me = { ...this.me, unreadNotices: this.me.unreadNotices + 1, requests: { ...this.me.requests, follows: this.me.requests.follows + Number(kind === "follow_request") } };
        }
        if (e.notice.who) noteName(e.notice.who.address, e.notice.who.name, e.notice.who.picture);
        for (const f of this.news) f(e);
        return this.changed();
      case "post":
        if (e.post.author.name) noteName(e.post.author.address, e.post.author.name, e.post.author.picture);
        for (const f of this.posts) f(e);
        return;
      case "post_changed":
        for (const f of this.posts) f(e);
        return;
      case "taunt": {
        if (e.clash !== this.fight) return;
        feel("pop");
        const t = { key: ++this.temp, name: e.name, side: e.side, sticker: e.sticker };
        this.taunts = [...this.taunts.slice(-7), t];
        setTimeout(() => ((this.taunts = this.taunts.filter((x) => x !== t)), this.changed()), 2_600);
        return this.changed();
      }
      case "bout":
        for (const f of this.bouts) f(e.bout);
        return;
      default:
        return;
    }
  }
}

export const store = new Store();
if (import.meta.env.DEV) (window as unknown as { __social: unknown }).__social = { store, social };

/** Any part of the store, and a render whenever something in it changes. */
export function useStore(): Store {
  useSyncExternalStore(store.subscribe, store.snapshot);
  return store;
}

interface Unlock {
  /** One passkey approval that opens the chat in this browser. Says why if it was refused, and null if it is open. */
  unlock(account?: string): Promise<string | null>;
  busy: boolean;
  error: string | null;
}
const Ctx = createContext<Unlock>({ unlock: async () => "The app is still starting.", busy: false, error: null });

export function SocialProvider({ children }: { children: ReactNode }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!w.restoring) void store.use(w.address);
  }, [w.address, w.restoring]);
  const { kit, address } = w;
  const unlock = useCallback(async (account = address) => {
    if (store.standing === "ready") return null;
    setBusy(true);
    setError(null);
    try {
      // An account made a moment ago may not have reached the store by itself yet.
      if (account) await store.use(account);
      if ((store.standing as Standing) === "ready") return null;
      // The account's first rule, the one its passkey was made with.
      await store.signIn((entry, expiration) => kit.signAuthEntry(entry, { contextRuleIds: [0], expiration }));
      return null;
    } catch (e) {
      const why = /NotAllowedError|timed out or was not allowed/.test(says(e)) ? "The passkey prompt was cancelled or timed out." : says(e);
      setError(why);
      return why;
    } finally {
      setBusy(false);
    }
  }, [kit, address]);
  const value = useMemo(() => ({ unlock, busy, error }), [unlock, busy, error]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useUnlock = () => useContext(Ctx);
/** Runs something only an open chat can do: opens it first, with the account's passkey, if it isn't open yet. */
export function useTalk() {
  const { unlock } = useUnlock();
  return useCallback(
    async <T,>(who: string, f: () => Promise<T>): Promise<T> => {
      const why = await unlock(who);
      if (why) throw new Error(why);
      return f();
    },
    [unlock],
  );
}

/** One channel, loaded and kept live while the caller is on screen. */
export function useThread(id: string): Thread {
  const s = useStore();
  const { standing } = s;
  useEffect(() => (standing === "loading" ? undefined : store.show(id)), [id, standing]);
  return s.thread(id);
}

/** A squad's page and its people, loaded once and kept fresh by the stream. */
export function useSquadServer(id: string) {
  const s = useStore();
  const [failed, setFailed] = useState<{ as: string; why: string } | null>(null);
  const [n, again] = useState(0);
  const { standing } = s;
  // A refusal counts only for who asked: what a stranger may not see says nothing about you once your chat is open.
  const as = `${id}:${standing}:${n}`;
  const error = failed?.as === as ? failed.why : null;
  useEffect(() => {
    if (standing === "loading") return;
    let off = false;
    store.loadSquad(id).catch((e) => !off && setFailed({ as, why: says(e) }));
    return () => {
      off = true;
    };
  }, [id, standing, as]);
  return { squad: s.squads.get(id), mates: s.mates.get(id), error, reload: () => again((x) => x + 1) };
}

/** Whether the server said where somebody is at all. */
export const presenceKnown = (s: Store, p: Pick<Person, "address" | "presence">) => !!(s.presence.get(p.address) ?? p.presence);
/** Where somebody is: what the stream said last, or what came with their name. */
export const presenceOf = (s: Store, p: Pick<Person, "address" | "presence">): Presence["state"] => (s.presence.get(p.address) ?? p.presence)?.state ?? "offline";
