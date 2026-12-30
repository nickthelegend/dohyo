/**
 * Squads as servers, chat, people and calls: the types the social server speaks, and a client for it.
 *
 * Three rules shape all of it:
 * - **Nobody can speak as somebody else.** One passkey approval signs you in and approves a chat key made in this
 *   browser. That key signs every action after it. It can only talk: no contract knows it, so it can't move XLM.
 * - **Facts come from the chain.** A card carries only a reference ("clash 86"). The server reads the rest itself,
 *   so a message can't claim a fight, a win or a balance that isn't there.
 * - **One stream.** Everything that changes arrives over one connection, which catches up after a break.
 *
 * Amounts are stroops as strings, because JSON has no bigint: `stroopsToXlm(BigInt(x))`. Times are milliseconds,
 * except a fight's bell (`startTs`, `endTs`, `lockTs`), which is unix seconds like on chain.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { GoalId, GoalLevel, Goals } from "./goals.js";
import { Account, Address, buildAuthorizationEntryPreimage, hash, nativeToScVal, Operation, rpc, scValToNative, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { closesAt } from "./agon.js";
import type { TechniqueId, Tournament } from "./bout.js";
import { patient, server as testnet } from "./chain.js";
import { TESTNET, stroopsToXlm } from "./network.js";
import { credentialAddress } from "./relay.js";
import type { ClashStatus, RoundStatus, RoyaleStatus } from "./types.js";

/* ------------------------------------------------ limits, the same on both sides */

export const SOCIAL_LIMITS = {
  /** Characters in a chat message, a call, a name, a bio, a channel name and its topic. */
  text: 1_000,
  /** The highest limit of fights a day somebody can set for themselves. */
  playFights: 1_000,
  post: 280,
  name: 24,
  bio: 160,
  channel: 24,
  topic: 120,
  /** Channels a captain can add to the three every squad has. */
  extraChannels: 5,
  /** Messages you can send somebody who hasn't answered your request yet. */
  requestMessages: 3,
  mentions: 10,
  /** Different emoji on one message. */
  reactions: 20,
  /** Slow mode, in seconds. 0 is off. */
  slowMode: [0, 5, 15, 30, 60, 300],
  /** An invite link's life, in hours. */
  inviteHours: [1, 24, 168],
} as const;

/** Say this where a DM starts. They are kept as text on the server, so never call them private or encrypted. */
export const DM_NOTE = "Our server can read these messages.";

/** The six reactions one tap away. Any other emoji works too. */
export const QUICK_REACTIONS = ["🔥", "👏", "😂", "😮", "💪", "👀"] as const;

/* ------------------------------------------------ people */

/** Where somebody is right now. "fighting" and the fight's number come from the chain. */
export interface Presence {
  state: "online" | "fighting" | "watching" | "offline";
  /** The clash they are in, or watching. */
  clash?: string;
}

export interface Person {
  address: string;
  /** Empty if they never chose one: show the short address. */
  name: string;
  /** A picture's id in the app's own set, or empty. The server takes no uploads. */
  picture: string;
  /** True for the house's own fighters. Never hide this. */
  house?: boolean;
  /** Left out when you may not see it (a private profile, or someone who blocked you). */
  presence?: Presence;
}

export type FollowState = "none" | "requested" | "following";

export interface Profile extends Person {
  bio: string;
  private: boolean;
  joinedAt: number;
  followers: number;
  following: number;
  /** You towards them, and them towards you. */
  you: FollowState;
  them: FollowState;
  blocked: boolean;
  muted: boolean;
  /** Read from the Clash contract. Null when the chain didn't answer. */
  record: { fights: number; wins: number; losses: number; draws: number } | null;
  /** This week's place on the Season board, or null if they have no points. */
  rank: number | null;
  /** Empty for a private profile you don't follow. */
  lastFights: ClashCard[];
  /** How often they won each way, seen in the prices. Empty for a private profile you don't follow. */
  techniques: Partial<Record<TechniqueId, number>>;
  /** This week's counted fights on cards of fifteen. Null for a house bot, for a private profile you don't follow, and until the server has read the week. */
  tournament: Tournament | null;
  squads: SquadBrief[];
}

/** What you set about yourself. */
export interface Settings {
  private: boolean;
  /** Whose messages arrive without a request: everybody's, or only those of people you follow. */
  dms: "everyone" | "following";
  notify: Record<NoticeKind, boolean>;
}

/**
 * What somebody set for themselves, and what they have used of it today. This app's relay won't pay for a fight above
 * it. The account isn't locked: a player who pays their own fees can still call the contracts, so never say it is.
 */
export interface PlayLimits {
  /** `most` null: no limit. `next`: a looser one that was asked for, and when it begins. */
  fights: { most: number | null; today: number; next: { most: number | null; at: number } | null };
  /** Test XLM staked, in stroops. */
  xlm: { most: string | null; today: string; next: { most: string | null; at: number } | null };
  /** This app starts nothing before then. Null: not on a break. */
  breakUntil: number | null;
  /** Midnight UTC, when `today` starts again. Show it in the player's own time: 05:30 in India. */
  dayEnds: number;
}

/** Stroops as XLM, to the last one. */
export const exactXlm = (stroops: string | bigint) => stroopsToXlm(BigInt(stroops), 7).replace(/\.?0+$/, "");
/**
 * Why this app won't start a fight with this stake now, or null if it will. The app asks before the passkey prompt and
 * gets the player's own time. The relay asks again and says it in UTC.
 */
export function playRefusal(l: PlayLimits, stake: bigint, timeZone?: string): string | null {
  const at = (ms: number, day = false) => `${new Intl.DateTimeFormat("en-GB", { ...(day ? { day: "numeric", month: "short" } : {}), hour: "2-digit", minute: "2-digit", timeZone }).format(ms)}${timeZone === "UTC" ? " UTC" : ""}`;
  if (l.breakUntil !== null) return `You're on a break. This app won't start more fights until ${at(l.breakUntil, true)}.`;
  const resets = `It resets at ${at(l.dayEnds)}.`;
  if (l.fights.most !== null && l.fights.today >= l.fights.most) return `This app won't start more fights today. You set ${l.fights.most} a day as your most. ${resets}`;
  const all = BigInt(l.xlm.today) + stake;
  if (l.xlm.most !== null && all > BigInt(l.xlm.most)) return `This app won't start that fight today. It would make ${exactXlm(all)} XLM, and you set ${exactXlm(l.xlm.most)} a day as your most. ${resets}`;
  return null;
}

/* ------------------------------------------------ cards: facts about a fight, read from the chain by the server */

/** What a sender names. The server reads everything else, and refuses what doesn't exist. */
export type CardRef =
  | { kind: "clash"; id: string }
  | { kind: "royale"; id: string }
  /** `player` is whose bet it is. */
  | { kind: "bet"; room: number; lockTs: number; player: string }
  /** A vote in this squad's own inbox. */
  | { kind: "vote"; squad: string; id: string }
  | { kind: "squad"; id: string }
  /** A party game. Only opening one makes its card. */
  | { kind: "party"; id: string };

export interface CardSide {
  player: string | null;
  name: string;
  /** Empty while the other side is still open to any coin. */
  symbol: string;
  up: boolean;
  /** Contract prices and score, as strings. Only once the fight is final. */
  start?: string;
  end?: string;
  score?: string;
}

/** A challenge while it is open, a live fight after that, then its result. The same card all the way. */
export interface ClashCard {
  kind: "clash";
  id: string;
  /** "Live" is a matched clash whose bell has rung and whose result isn't on chain yet. */
  status: ClashStatus | "Live";
  stake: string;
  startTs: number;
  endTs: number;
  rounds: number;
  a: CardSide;
  b: CardSide;
  /** Only this address may join. */
  invited: string | null;
  winner: string | null;
  /** True if the oracle had no price and both stakes went back. */
  stale: boolean;
  /** How it was won, once the server knows. */
  technique?: TechniqueId;
  /** Set when both sides are squad vaults. */
  war?: { a: SquadBrief; b: SquadBrief };
}

/** What the server adds to a clash for everybody alike. Who won is the contract's, never this. */
export interface Bout {
  clash: string;
  /** How far apart, in %, two sides like these usually end: the ring's size, see `leadOf`. Fixed the first time it's asked for. Null without a rival or a measurement: use `PULL`. */
  pull: number | null;
  /** Null until the fight is settled with a winner and the server has looked. A fight without minute prices is "oshidashi" and isn't collected. */
  technique: TechniqueId | null;
  /** Whether the Season contract gave points for it. Null until it has scored the fight. */
  counted: boolean | null;
  /** How far each corner's wrestler is dressed up (goals.ts). It says nothing about how they fight. */
  looks: { a: GoalLevel; b: GoalLevel };
}

export interface RoyaleCard {
  kind: "royale";
  id: string;
  status: RoyaleStatus;
  stake: string;
  startTs: number;
  players: number;
  maxPlayers: number;
  winner: string | null;
}

export interface BetCard {
  kind: "bet";
  room: number;
  roomName: string;
  symbol: string;
  lockTs: number;
  endTs: number;
  player: string;
  up: boolean;
  amount: string;
  payout: string;
  status: RoundStatus;
  /** Null until the round is final, and when it was refunded. */
  won: boolean | null;
}

/** A vault's vote. It moves when two of the three keyholders have signed. */
export interface VoteCard {
  kind: "vote";
  squad: string;
  id: string;
  summary: string;
  /** Keyholders who signed. */
  signers: string[];
  needed: number;
  /** Why the squad's house bot won't sign after one person, in words. */
  needsTwo?: string;
  status: "collecting" | "submitted" | "failed";
  hash?: string;
  error?: string;
}

export interface SquadCard extends SquadBrief {
  kind: "squad";
  balance: string;
  wins: number;
  losses: number;
}

/** A party game in its channel: who is in, and at the end the result. */
export interface PartyCard {
  kind: "party";
  id: string;
  channel: string;
  host: string;
  state: Party["state"];
  why?: string;
  players: { address: string; name: string; points: number }[];
  /** Whoever has the most points once it is over. Several if they are level, nobody if nobody scored. */
  winners: string[];
}
export type Card = (ClashCard | RoyaleCard | BetCard | VoteCard | SquadCard | PartyCard) & {
  /** When the server last read it from the chain. */
  checkedAt: number;
};

/** Whether this account can take an open challenge with one tap: until four minutes before its bell, like every corner. */
export function canAccept(card: ClashCard, me: string | null | undefined, now = Date.now()): boolean {
  return !!me && card.status === "Open" && now / 1000 <= closesAt(card.startTs) && card.a.player !== me && (!card.invited || card.invited === me);
}

/* ------------------------------------------------ a party game */

/** The coins of the party game: they trade all the time on Coinbase, so `${symbol}-USD` has a line to watch. */
export const PARTY_COINS = ["BTC", "ETH", "SOL", "XRP", "XLM", "LINK", "AVAX", "ADA"] as const;
export const PARTY = {
  /** Players at the table. */
  least: 2, most: 8,
  rounds: 5,
  /** Milliseconds: the countdown, to draw a line, for a line that is on its way, until the price decides, to look at the result. */
  countdown: 5_000, pick: 12_000, grace: 500, run: 15_000, show: 6_000,
  /** A table nobody touches is cleared away. */
  idle: 5 * 60_000,
  /** Closest, second, third. */
  points: [3, 2, 1],
} as const;

/**
 * "Closest": 2 to 8 people of a squad guess where a coin's price will be, five times. Points only, never XLM. Everybody
 * sees the same chart, draws a line and learns the others' lines when all are locked. The price that decides is the
 * last trade on Coinbase at or before `endsAt`, read by the server, so it is one price for all.
 */
export interface Party {
  id: string;
  squad: string;
  channel: string;
  host: string;
  /** "off": it never began, or it broke off. `why` says it in words. */
  state: "lobby" | "on" | "over" | "off";
  why?: string;
  /** Whoever isn't `here` has closed the page. */
  players: { address: string; name: string; ready: boolean; here: boolean; points: number }[];
  /** Milliseconds of the server's clock (`hello.serverTime`). Set when everybody is ready or the host starts. */
  startsAt: number | null;
  /** When a table nobody touches is cleared away. */
  closesAt: number;
  /** The rounds that have begun. */
  rounds: PartyRound[];
  of: number;
}
export interface PartyRound {
  n: number;
  symbol: string;
  /** "void": no price could decide it, so it gives no points. `why` says it in words. */
  state: "pick" | "run" | "done" | "void";
  why?: string;
  opensAt: number;
  /** A line counts until half a second after this, for a slow phone. Of several, the last one counts. */
  locksAt: number;
  endsAt: number;
  /** The price when the round opened, and how far everybody's chart reaches up and down from there. */
  from: string;
  band: string;
  /** Who has drawn a line. Where, nobody learns before all are locked. */
  locked: string[];
  /**
   * From "run" on, closest first. `off` is how far the line was from the price. The closest gets 3 points, the second 2,
   * the third 1. Two lines equally close share the better points, and the place after them stays empty: 3, 3, 1.
   */
  lines: { who: string; price: string; off?: string; points?: number }[];
  /** The price that decided. */
  price?: string;
  /** Your own line, in an answer to you. Never on the stream. */
  mine?: string;
}
export type PartyMove = { join: true } | { leave: true } | { ready: boolean } | { start: true } | { price: string };

/* ------------------------------------------------ channels and messages */

/**
 * Where people talk. Ids are readable and never change:
 * `squad:3:general`, `dm:<address>~<address>`, `room:1`, `clash:86`, `royale:4`.
 */
export type ChannelKind = "squad" | "dm" | "room" | "clash" | "royale";
export const BUILTIN_CHANNELS = ["general", "calls", "wars"] as const;

export const roomChannel = (id: number | bigint | string) => `room:${id}`;
export const clashChannel = (id: number | bigint | string) => `clash:${id}`;
export const royaleChannel = (id: number | bigint | string) => `royale:${id}`;
export const squadChannel = (squad: number | bigint | string, slug: string = "general") => `squad:${squad}:${slug}`;
/** The same from either side. */
export const dmChannel = (a: string, b: string) => `dm:${[a, b].sort().join("~")}`;

export interface Channel {
  id: string;
  kind: ChannelKind;
  name: string;
  topic: string;
  /** Squad channels only. */
  squad?: string;
  /** #general, #calls and #wars can't be removed. */
  builtin?: boolean;
  slowMode: number;
  /** Null when there is nothing in it yet. */
  last: { id: number; at: number; author: string; name: string; preview: string } | null;
  unread: number;
  mentions: number;
  lastRead: number;
  muted: boolean;
}

export interface Dm extends Channel {
  kind: "dm";
  with: Person;
  /** "request": they wrote to you and you haven't answered. "sent": you wrote and they haven't. */
  state: "open" | "request" | "sent";
  /** The newest message they have read, for ticks. 0 if they haven't read any. */
  seenUpTo: number;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
}

/** One tool call the coach made, shown as it was. */
export interface CoachCall {
  tool: string;
  input: unknown;
  output: string;
}

export interface CoachAnswer {
  ok: boolean;
  model?: string;
  answer?: string;
  steps?: CoachCall[];
  error?: string;
}

export interface SocialMessage {
  /** Grows. A higher number is a newer message, in every channel. */
  id: number;
  channel: string;
  /** "bot" posts only facts from the chain. "coach" is Claude. Mark both. */
  by: "player" | "bot" | "coach";
  /** Empty for the bot and the coach. */
  author: string;
  name: string;
  picture: string;
  at: number;
  text: string;
  /** A sticker's id, "pack/name". */
  sticker?: string;
  /** The message this one answers. `gone` if it was deleted. */
  reply?: { id: number; author: string; name: string; preview: string; gone?: boolean };
  /** Addresses named in the text. */
  mentions: string[];
  card?: Card;
  reactions: Reaction[];
  deleted?: "author" | "captain";
  /** False for messages from before sign-in existed: nobody can prove who wrote those. Mark them. */
  signed: boolean;
  /** The transaction behind a bot message. */
  hash?: string;
  coach?: { ok: boolean; model?: string; steps: CoachCall[]; error?: string };
  /** The `nonce` this message was sent with, so the sender can match it to what it already shows. */
  nonce?: string;
}

export interface MessagePage {
  /** Oldest first. */
  messages: SocialMessage[];
  /** Whether there is more before the first one, and after the last one. */
  before: boolean;
  after: boolean;
}

/* ------------------------------------------------ squads as servers */

export type SquadRole = "captain" | "keyholder" | "friend";

export interface SquadBrief {
  /** Address marked as the founder’s second key, if any. */
  secondKey?: string;
  id: string;
  name: string;
  /** Pictures chosen by the captain, as ids in the app's own set. Empty until then. */
  crest: string;
  banner: string;
  level: number;
}

/** One squad on the left rail. */
export interface SquadRail extends SquadBrief {
  role: SquadRole;
  unread: number;
  mentions: number;
}

export interface SquadMate extends Person {
  role: SquadRole;
  /** True if they hold one of the vault's three keys. That is on chain; a friend's place is only on this server. */
  key: boolean;
  since: number;
}

export interface SquadServer extends SquadBrief {
  about: string;
  /** Null until three keyholders are in. */
  vault: string | null;
  createdAt: number;
  /** "open": anybody can join as a friend from Discover. "invite": only with a link. */
  joining: "open" | "invite";
  /** All read from the chain. */
  facts: SquadFacts;
  /** Your part in it, or null if you only look at its page. Channels are empty then. */
  role: SquadRole | null;
  channels: Channel[];
  counts: { keyholders: number; friends: number; online: number; fighting: number };
}

export interface SquadFacts {
  balance: string;
  fights: number;
  wins: number;
  losses: number;
  draws: number;
  /** Fights against another squad's vault that this vault won. */
  warsWon: number;
}

/** A squad in Discover, on the podium or in search. */
export interface SquadListing extends SquadBrief {
  about: string;
  joining: "open" | "invite";
  facts: SquadFacts;
  members: number;
  role: SquadRole | null;
}

export interface Podium {
  /** Unix seconds: the week the wins were counted in. */
  from: number;
  to: number;
  /** The three squads with the most wins this week, best first. Fewer if fewer won. */
  squads: (SquadListing & { weekWins: number })[];
}

/** A friend's invite link. It gives a seat in the chat, never a key to the vault. */
export interface Invite {
  /** Only given to whoever made it, once. The server keeps a hash. */
  code: string;
  squad: string;
  by: string;
  expiresAt: number;
  uses: number;
  /** 0 is no limit. */
  maxUses: number;
}
export type InviteRecord = Omit<Invite, "code"> & { id: string };

/** Ten points a fight won, fifteen more if it was a war, one for each 10 XLM in the vault up to 200. Chain facts only. */
export function squadPoints(f: SquadFacts): number {
  return f.wins * 10 + f.warsWon * 15 + Math.min(200, Number(BigInt(f.balance) / 100_000_000n));
}
/** Level 2 takes 20 points, 3 takes 60, 4 takes 120: each step is 20 points longer than the last. */
export function squadLevel(f: SquadFacts): { level: number; points: number; next: number } {
  const points = squadPoints(f);
  const level = Math.floor((1 + Math.sqrt(1 + (points * 2) / 5)) / 2);
  return { level, points, next: 10 * level * (level + 1) };
}

/* ------------------------------------------------ calls, notices, search */

/** A short post that carries a real fight or bet of its author. */
export interface Post {
  id: number;
  author: Person;
  at: number;
  text: string;
  /** Only the author's own clash or bet. A reply has none. */
  call: (ClashCard | BetCard) & { checkedAt: number } | null;
  /** The post this one answers. */
  parent: number | null;
  likes: number;
  liked: boolean;
  replies: number;
  deleted?: boolean;
}

export interface PostPage {
  posts: Post[];
  more: boolean;
}

/** What somebody called in a clash: their coin and direction, or null if they aren't in it. */
export function callIn(card: ClashCard, who: string): { symbol: string; up: boolean } | null {
  const s = card.a.player === who ? card.a : card.b.player === who ? card.b : null;
  return s && s.symbol ? { symbol: s.symbol, up: s.up } : null;
}

export const NOTICE_KINDS = ["follow", "follow_request", "follow_accepted", "dm_request", "reply", "mention", "like", "challenge", "fight_ended", "vote"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export interface Notice {
  id: number;
  kind: NoticeKind;
  at: number;
  read: boolean;
  /** Who caused it. Missing for a fight that ended. */
  who?: Person;
  /** Where a tap leads. */
  channel?: string;
  message?: number;
  clash?: string;
  squad?: string;
  post?: number;
  /** A line of what was said, or how the fight ended. */
  text: string;
}

export interface SearchResult {
  players: Person[];
  squads: SquadListing[];
  coins: { symbol: string; feed: number }[];
  fights: ClashCard[];
}

/** Everything the app needs right after sign-in, in one read. */
export interface Me {
  profile: Profile;
  settings: Settings;
  squads: SquadRail[];
  dms: Dm[];
  /** DM requests waiting, and follow requests waiting. */
  requests: { dms: number; follows: number };
  unreadNotices: number;
  blocked: Person[];
  mutedPeople: string[];
  /** Where to resume the stream from. */
  seq: number;
}

/* ------------------------------------------------ the event stream */

/**
 * What the stream sends. Events with a number (`id:` in the stream) are kept for a day, and a client that comes back
 * gets the ones it missed. Presence, typing, taunts and the crowd have none: the next one replaces them.
 */
export type SocialEvent =
  /** First on every connection. `stream` names it for `look`. */
  | { type: "hello"; stream: string; seq: number; serverTime: number; signedIn: boolean }
  /** Too much was missed to replay. Load everything again. */
  | { type: "reset" }
  /** The session ended: signed out, or its chat key ran out. */
  | { type: "signed_out"; why: string }
  | { type: "message"; message: SocialMessage }
  | { type: "message_deleted"; channel: string; id: number; by: "author" | "captain" }
  /** The message's whole list, after the change. */
  | { type: "reactions"; channel: string; id: number; reactions: Reaction[] }
  /** A card in this message changed on chain. */
  | { type: "card"; channel: string; id: number; card: Card }
  /** Your own marks, so every tab agrees. */
  | { type: "read"; channel: string; lastRead: number; unread: number; mentions: number }
  /** How far the other person has read your DM. */
  | { type: "seen"; channel: string; upTo: number }
  | { type: "typing"; channel: string; who: string; name: string }
  | { type: "presence"; who: string; presence: Presence }
  /** A squad's page, settings, facts or channels changed: `squad(id)` again. */
  | { type: "squad_changed"; squad: string }
  | { type: "member_joined"; squad: string; member: SquadMate }
  /** If `who` is you, close the squad. */
  | { type: "member_left"; squad: string; who: string }
  | { type: "dm_changed"; channel: string; state: Dm["state"] | "closed" }
  | { type: "notice"; notice: Notice }
  | { type: "post"; post: Post }
  /** Likes, replies, its call's state, or that it was deleted. */
  | { type: "post_changed"; id: number; likes: number; replies: number; call: Post["call"]; deleted?: boolean }
  /** A sticker thrown in a live fight. `side`: the thrower's corner, or null for somebody watching. */
  | { type: "taunt"; clash: string; who: string; name: string; side: 0 | 1 | null; sticker: string; at: number }
  /** The whole table, after every change. It isn't kept: after a break ask for it with `party(id)`. */
  | { type: "party"; party: Party }
  /** The whole of it, whenever something in it changed, to whoever has the fight open. */
  | { type: "bout"; bout: Bout }
  /** How many people have this fight open. */
  | { type: "crowd"; clash: string; watching: number };

/* ------------------------------------------------ signed actions */

/**
 * Everything that changes something, by name: what it takes, and what comes back.
 * Each one is signed by the chat key and works once.
 */
export interface SocialActions {
  "message.send": { in: { channel: string; text?: string; sticker?: string; replyTo?: number; mentions?: string[]; card?: CardRef }; out: SocialMessage };
  "message.delete": { in: { id: number }; out: { ok: true } };
  "message.react": { in: { id: number; emoji: string; on: boolean }; out: { reactions: Reaction[] } };

  "profile.edit": { in: { name?: string; bio?: string; picture?: string }; out: Profile };
  "settings.edit": { in: Partial<Omit<Settings, "notify">> & { notify?: Partial<Record<NoticeKind, boolean>> }; out: Settings };
  "person.follow": { in: { who: string; on: boolean }; out: { you: FollowState } };
  /** Answers somebody's request to follow you. */
  "follow.answer": { in: { who: string; accept: boolean }; out: { ok: true } };
  "person.block": { in: { who: string; on: boolean }; out: { ok: true } };
  "person.mute": { in: { who: string; on: boolean }; out: { ok: true } };
  "channel.mute": { in: { channel: string; on: boolean }; out: { ok: true } };
  /** Goes to whoever runs this server. */
  report: { in: { who: string; why: string; message?: number; post?: number }; out: { ok: true } };
  "dm.answer": { in: { channel: string; accept: boolean }; out: { ok: true } };

  /** Captain only, down to `invite.revoke`. */
  "squad.edit": { in: { squad: string; about?: string; crest?: string; banner?: string; joining?: "open" | "invite" }; out: SquadServer };
  "channel.add": { in: { squad: string; name: string; topic?: string }; out: Channel };
  "channel.edit": { in: { channel: string; topic?: string; slowMode?: number }; out: Channel };
  "channel.remove": { in: { channel: string }; out: { ok: true } };
  "friend.remove": { in: { squad: string; who: string }; out: { ok: true } };
  "invite.make": { in: { squad: string; hours: number; maxUses?: number }; out: Invite };
  "invite.revoke": { in: { squad: string; id: string }; out: { ok: true } };
  /** Joins as a friend: with a code, or without one if the squad is open. */
  "squad.join": { in: { squad: string; code?: string }; out: SquadServer };
  /** Friends only. A keyholder's seat is on chain. */
  "squad.leave": { in: { squad: string }; out: { ok: true } };

  "post.send": { in: { text: string; call?: Extract<CardRef, { kind: "clash" | "bet" }>; parent?: number }; out: Post };
  "post.like": { in: { id: number; on: boolean }; out: { likes: number } };
  "post.delete": { in: { id: number }; out: { ok: true } };

  /** Sets up a table in a squad's channel, with you at it. One at a time in each channel. */
  "party.open": { in: { channel: string }; out: Party };
  /** Your own most a day, or null for none. Stricter counts at once, looser after 24 hours. `xlm` is stroops. */
  "play.limits": { in: { fights?: number | null; xlm?: string | null }; out: PlayLimits };
  /** A break of 1, 7 or 30 days. 0 ends it, 24 hours from now. */
  "play.break": { in: { days: number }; out: PlayLimits };
  "taunt.throw": { in: { clash: string; sticker: string }; out: { ok: true } };
  /** One of today's goals that only the page can see. Twice, or one that isn't today's, changes nothing. */
  "goal.done": { in: { goal: Exclude<GoalId, "say"> }; out: Goals };
  /** Ends this chat key now, or every key of the account. */
  "session.end": { in: { everywhere?: boolean }; out: { ok: true } };
  /** A new token for the same chat key. The one action that needs no token. */
  "session.renew": { in: Record<string, never>; out: { token: string; tokenExpiresAt: number } };
}
export type ActionName = keyof SocialActions;

/** An action as it travels. `sig` is the chat key's ed25519 signature over `signedBytes`. */
export interface Signed<K extends ActionName = ActionName> {
  type: K;
  body: SocialActions[K]["in"];
  /** The chat key's public half, hex. */
  key: string;
  /** Milliseconds, the server's clock. Refused when it is more than two minutes off. */
  at: number;
  /** Random. The server takes each one once. */
  nonce: string;
  sig: string;
}

/** JSON with its keys in order and nothing undefined, so both sides sign the same bytes. */
export function canonical(v: unknown): string {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("only finite numbers can be signed");
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  throw new Error(`a ${typeof v} can't be signed`);
}

/**
 * What the chat key signs: the network, the site the key was approved for, the account, and the whole action. So a
 * signature can't be used on another site, for another account, for another action, or a second time.
 */
export function signedBytes(home: string, account: string, s: Omit<Signed, "sig">): Uint8Array {
  return new TextEncoder().encode(["agon-social-v1", TESTNET.passphrase, home, account, s.key, s.type, s.at, s.nonce, canonical(s.body)].join("\n"));
}

/** Whether a chat key really signed this action for this account on this site. */
export function checkSignature(home: string, account: string, s: Signed): boolean {
  try {
    return /^[0-9a-f]{64}$/.test(s.key) && /^[0-9a-f]{128}$/.test(s.sig) && ed25519.verify(unhex(s.sig), signedBytes(home, account, s), unhex(s.key));
  } catch {
    return false;
  }
}

/* ------------------------------------------------ text */

/**
 * Text as it is signed, sent and kept: no control characters, no characters that turn text around, no blank lines
 * piled up. The server refuses text this would change, so what was signed is what is stored.
 */
export function cleanText(s: string, max: number = SOCIAL_LIMITS.text): string {
  const t = s
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff\ufff9-\ufffb]/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return Array.from(t).slice(0, max).join("").trim();
}

/** A name: letters, numbers, spaces and . _ - ' only, so it can't carry markup or pretend to be a badge. */
export function cleanName(s: string): string {
  return Array.from(cleanText(s, 200).replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, "").replace(/\s+/g, " ").trim())
    .slice(0, SOCIAL_LIMITS.name)
    .join("")
    .trim();
}

/** A name somebody can't have: the reason in words to show, and one like it that is free, if there is one. */
export interface NameNo {
  why: string;
  free: string | null;
}

/* ------------------------------------------------ errors */

export type SocialErrorCode =
  | "SIGN_IN" // no session: sign in with the passkey
  | "TOKEN_EXPIRED" // the client renews it by itself
  | "KEY_EXPIRED" // the chat key ran out or was ended: sign in again
  | "BAD_SIGNATURE"
  | "REPLAYED"
  | "CLOCK" // the action's time is too far off
  | "NOT_ALLOWED"
  | "BLOCKED"
  | "NOT_FOUND"
  | "BAD_INPUT"
  | "NOT_ON_CHAIN" // the card names something the chain doesn't have
  | "SLOW_DOWN" // see `retryAfter`
  | "SETUP_REQUIRED"
  | "CHAIN_DOWN" // testnet didn't answer
  | "STARTING" // a new server is reading testnet for the first time: the client waits by itself
  | "OFFLINE" // the server didn't answer
  | "INTERNAL";

export class SocialError extends Error {
  constructor(
    message: string,
    readonly code: SocialErrorCode,
    readonly status = 0,
    /** Seconds until it is worth trying again. */
    readonly retryAfter?: number,
    /** With REPLAYED: what the action did the first time. */
    readonly result?: unknown,
  ) {
    super(message);
    this.name = "SocialError";
  }
}

/* ------------------------------------------------ the chat key */

/** A chat key. Signs, and never shows its secret half. */
export interface ChatKey {
  /** Hex. */
  publicKey: string;
  sign(bytes: Uint8Array): Promise<Uint8Array>;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
function unhex(h: string): Uint8Array {
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error("not hex");
  return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
}

/** What a browser keeps: a key pair it can use but can't read out, or a seed where the browser has no Ed25519. */
type Kept = { pair: CryptoKeyPair } | { seed: Uint8Array };

async function chatKeyOf(kept: Kept): Promise<ChatKey> {
  if ("seed" in kept) return { publicKey: hex(ed25519.getPublicKey(kept.seed)), sign: async (b) => ed25519.sign(b, kept.seed) };
  const { privateKey, publicKey } = kept.pair;
  return {
    publicKey: hex(new Uint8Array(await crypto.subtle.exportKey("raw", publicKey))),
    sign: async (b) => new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, b as BufferSource)),
  };
}

async function newKept(): Promise<Kept> {
  try {
    return { pair: (await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"])) as CryptoKeyPair };
  } catch {
    return { seed: crypto.getRandomValues(new Uint8Array(32)) };
  }
}

/** A signed-in browser. */
export interface SocialSession {
  account: string;
  /** The site the key was approved for. Part of every signature. */
  home: string;
  /** Hex, the public half. */
  key: string;
  /** Milliseconds. After this a new passkey approval is needed. */
  keyExpiresAt: number;
  token: string;
  tokenExpiresAt: number;
}

/** Where a session waits between visits. */
export interface SessionStore {
  load(account: string): Promise<{ session: SocialSession; kept: unknown } | null>;
  save(account: string, v: { session: SocialSession; kept: unknown }): Promise<void>;
  remove(account: string): Promise<void>;
}

/** Forgets everything when the process ends. For scripts, tests and private windows. */
export function memorySessions(): SessionStore {
  const m = new Map<string, { session: SocialSession; kept: unknown }>();
  return { load: async (a) => m.get(a) ?? null, save: async (a, v) => void m.set(a, v), remove: async (a) => void m.delete(a) };
}

/** IndexedDB, because it can hold a key the page itself can't read out. Local storage can't. */
export function browserSessions(name = "agon-social"): SessionStore {
  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
    new Promise<T>((ok, no) => {
      const open = indexedDB.open(name, 1);
      open.onupgradeneeded = () => open.result.createObjectStore("sessions");
      open.onerror = () => no(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("sessions", mode);
        const r = fn(tx.objectStore("sessions"));
        tx.oncomplete = () => (db.close(), ok(r.result));
        tx.onerror = tx.onabort = () => (db.close(), no(tx.error));
      };
    });
  return {
    load: async (a) => ((await run("readonly", (s) => s.get(a))) as { session: SocialSession; kept: unknown } | undefined) ?? null,
    save: async (a, v) => void (await run("readwrite", (s) => s.put(v, a))),
    remove: async (a) => void (await run("readwrite", (s) => s.delete(a))),
  };
}

/* ------------------------------------------------ sign-in */

/** What the server hands out: SEP-45 authorization entries, and what they say in plain fields. */
export interface SignInChallenge {
  /** Base64 XDR `SorobanAuthorizationEntries`: the server's, signed, and the account's, to sign. */
  authorization_entries: string;
  network_passphrase: string;
  /** The web-auth contract the entries call. It is only simulated: nothing is sent and nothing is paid. */
  web_auth_contract: string;
  server_account: string;
  home_domain: string;
  web_auth_domain: string;
  chat_key: string;
  /** Milliseconds. */
  chat_key_expires: number;
  server_time: number;
  /** The last ledger the account's signature should be good for. */
  expires_ledger: number;
}

/**
 * Signs the account's own entry (base64 XDR in, base64 XDR out). In the app:
 * `(entry, expiration) => kit.signAuthEntry(entry, { contextRuleIds: [0], expiration })`
 */
export type SignEntry = (entry: string, expirationLedger: number) => Promise<string>;

/**
 * SDF's web-auth contract on testnet (the one testanchor.stellar.org names in its stellar.toml). It does one thing:
 * ask the account and the server to authorise the arguments. Its code is pinned, so if it changes, sign-in stops.
 */
export const WEB_AUTH = {
  contract: "CD3LA6RKF5D2FN2R2L57MWXLBRSEWWENE74YBEFZSSGNJRJGICFGQXMX",
  wasmHash: "edda1959f82a268a518d7a274da6499dc75efadd4033de308b80a5a4c8aa0323",
  fn: "web_auth_verify",
} as const;

export const readEntries = (b64: string): xdr.SorobanAuthorizationEntry[] => xdr.decodeArray(xdr.SorobanAuthorizationEntry, b64, "base64", { maxLength: 3 });
export const writeEntries = (list: xdr.SorobanAuthorizationEntry[]): string => xdr.encodeArray(xdr.SorobanAuthorizationEntry, list, "base64");

/** An unsigned entry in which `address` authorises these sign-in arguments. */
export function webAuthEntry(address: string, args: Record<string, string>, nonce: bigint): xdr.SorobanAuthorizationEntry {
  const map = xdr.ScVal.scvMap(
    Object.keys(args)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: xdr.ScVal.scvString(args[k]) })),
  );
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({ address: Address.fromString(address).toScAddress(), nonce: xdr.Int64.fromString(String(nonce)), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: Address.fromString(WEB_AUTH.contract).toScAddress(), functionName: WEB_AUTH.fn, args: [map] }),
      ),
      subInvocations: [],
    }),
  });
}

/** What an entry authorises, if it is exactly one web-auth call and nothing under it. */
export function webAuthArgs(e: xdr.SorobanAuthorizationEntry): Record<string, string> {
  const f = e.rootInvocation.function;
  if (f.type !== "sorobanAuthorizedFunctionTypeContractFn" || e.rootInvocation.subInvocations.length) throw new Error("this isn't a sign-in: it would authorise something else");
  const call = f.contractFn;
  if (call.contractAddress.type !== "scAddressTypeContract" || StrKey.encodeContract(call.contractAddress.contractId.value) !== WEB_AUTH.contract || String(call.functionName) !== WEB_AUTH.fn || call.args.length !== 1)
    throw new Error("this isn't a sign-in: it would authorise something else");
  const args = scValToNative(call.args[0]) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)]));
}

/** Checks everything SEP-45 asks a client to check, before the passkey prompt. Returns the account's entry, to sign. */
export function openChallenge(c: SignInChallenge, expect: { account: string; chatKey: string; home: string }): string {
  const bad = (what: string) => new SocialError(`This sign-in request is wrong (${what}). Nothing was signed.`, "BAD_INPUT");
  if (c.network_passphrase !== TESTNET.passphrase) throw bad("another network");
  const entries = readEntries(c.authorization_entries);
  const said = entries.map((e) => canonical(webAuthArgs(e)));
  if (entries.length !== 2 || said[0] !== said[1]) throw bad("its two halves differ");
  const a = webAuthArgs(entries[0]);
  if (a.account !== expect.account) throw bad("another account");
  if (a.home_domain !== expect.home) throw bad("another site");
  if (a.chat_key !== expect.chatKey) throw bad("another chat key");
  if (a.chat_key_scope !== "chat" || a.chat_key_expires !== String(c.chat_key_expires)) throw bad("another scope or expiry");
  if (a.web_auth_domain_account !== c.server_account || !a.nonce) throw bad("another server");
  const theirs = entries.find((e) => credentialAddress(e) === c.server_account);
  const mine = entries.find((e) => credentialAddress(e) === expect.account);
  if (!theirs || !mine || !signedByServer(theirs, c.server_account)) throw bad("the server didn't sign it");
  return mine.toXDR("base64");
}

/** Whether a Stellar account's own key signed an entry. */
export function signedByServer(e: xdr.SorobanAuthorizationEntry, account: string): boolean {
  const c = e.credentials.type === "sorobanCredentialsAddress" ? e.credentials.address : e.credentials.type === "sorobanCredentialsAddressV2" ? e.credentials.addressV2 : null;
  if (!c || credentialAddress(e) !== account) return false;
  try {
    const [s] = scValToNative(c.signature) as { public_key: Uint8Array; signature: Uint8Array }[];
    const key = StrKey.decodeEd25519PublicKey(account);
    return hex(s.public_key) === hex(key) && ed25519.verify(new Uint8Array(s.signature), hash(buildAuthorizationEntryPreimage(e, c.signatureExpirationLedger, TESTNET.passphrase).toXDR()), new Uint8Array(key));
  } catch {
    return false;
  }
}

/** Puts the signed entry back beside the server's. */
export function sealChallenge(c: SignInChallenge, account: string, signed: string): string {
  return writeEntries(readEntries(c.authorization_entries).map((e) => (credentialAddress(e) === account ? xdr.SorobanAuthorizationEntry.fromXDR(signed, "base64") : e)));
}

/* ------------------------------------------------ proof that somebody wrote something */

/** What a message's author signed: the message with their chat key, and that chat key with their account's own key. */
export interface MessageProof {
  message: number;
  author: string;
  /** The site both signatures name. */
  home: string;
  signed: Signed<"message.send">;
  /** The account's half of its sign-in (base64 XDR `SorobanAuthorizationEntries`), as its passkey signed it. */
  approval: string;
}
export interface ProofCheck {
  ok: boolean;
  /** Each step in words, and whether it held. */
  steps: { ok: boolean; what: string }[];
  /** The passkey that approved the chat key, as the account's contract names it (base64 XDR), and the rules it signed under. Null for a plain Stellar account, whose address is its key. */
  signer: { key: string; rules: number[] } | null;
}

/** A passkey's own record of what it signed, for each passkey in a smart account's signature. */
export interface PasskeySignature {
  /** The signer as the account's contract names it. */
  signer: xdr.ScVal;
  authenticatorData: Uint8Array;
  clientData: Uint8Array;
  signature: Uint8Array;
}
const field = (m: xdr.ScVal | undefined, name: string) => (m?.type === "scvMap" ? m.map?.find((e) => e.key.type === "scvSymbol" && String(e.key.sym) === name)?.val : undefined);
const bytesOf = (v: xdr.ScVal | undefined) => (v?.type === "scvBytes" ? new Uint8Array(v.bytes.toBytes()) : undefined);
const passkeyRecord = (raw: Uint8Array): Omit<PasskeySignature, "signer"> | null => {
  try {
    const v = xdr.ScVal.fromXDR(raw as never);
    const [authenticatorData, clientData, signature] = ["authenticator_data", "client_data", "signature"].map((k) => bytesOf(field(v, k)));
    return authenticatorData && clientData && signature ? { authenticatorData, clientData, signature } : null;
  } catch {
    return null; // a plain 64-byte signature
  }
};
/** The signatures in a smart account's AuthPayload, by signer (base64 XDR, as the account's contract names it). None are checked yet. */
export function accountSignatures(signature: xdr.ScVal): Map<string, Uint8Array> {
  const signers = field(signature, "signers");
  return new Map((signers?.type === "scvMap" ? signers.map ?? [] : []).map((e) => [e.key.toXDR("base64"), bytesOf(e.val) ?? new Uint8Array()]));
}
export function passkeySignatures(signature: xdr.ScVal): PasskeySignature[] {
  return [...accountSignatures(signature)].flatMap(([signer, raw]) => {
    const r = passkeyRecord(raw);
    return r ? [{ signer: xdr.ScVal.fromXDR(signer, "base64"), ...r }] : [];
  });
}

const credentials = (e: xdr.SorobanAuthorizationEntry) => (e.credentials.type === "sorobanCredentialsAddress" ? e.credentials.address : e.credentials.type === "sorobanCredentialsAddressV2" ? e.credentials.addressV2 : null);

/** What one of a smart account's keys signs: OpenZeppelin's AuthDigestPreimage for this entry, hashed. */
export function accountDigest(e: xdr.SorobanAuthorizationEntry, expiration: number, rules: number[]): Uint8Array {
  const account = credentialAddress(e);
  if (!account) throw new Error("This entry isn't for an account.");
  const payload = hash(buildAuthorizationEntryPreimage(e, expiration, TESTNET.passphrase).toXDR());
  const pair = (k: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val });
  const ids = xdr.ScVal.scvVec(rules.map((r) => xdr.ScVal.scvU32(r)));
  // A struct, so a map with its names in order.
  return new Uint8Array(hash(xdr.ScVal.scvMap([pair("account", new Address(account).toScVal()), pair("context_rule_ids", ids), pair("signature_payload", xdr.ScVal.scvBytes(payload))]).toXDR()));
}

/**
 * Whether a smart account's key signed a digest, following the steps of its verifier contract: a passkey, or a plain
 * ed25519 key. Null if it didn't. Otherwise the site a passkey was used on, or "" for a plain key. Whether the key is
 * the account's is another question, which only testnet can answer: see `holdsKey`.
 */
export function signedDigest(signer: xdr.ScVal, digest: Uint8Array, signature: Uint8Array): string | null {
  try {
    const named = signer.type === "scvVec" ? signer.vec ?? [] : [];
    const key = bytesOf(named[2]);
    if (named.length !== 3 || !key || String(scValToNative(named[0])) !== "External") return null;
    const verifier = String(scValToNative(named[1]));
    if (verifier === TESTNET.oz.ed25519Verifier) return key.length === 32 && signature.length === 64 && ed25519.verify(signature, digest, key) ? "" : null;
    const s = passkeyRecord(signature);
    if (verifier !== TESTNET.oz.webauthnVerifier || key.length <= 65 || !s) return null;
    const client = JSON.parse(new TextDecoder().decode(s.clientData)) as { type: string; challenge: string; origin: string };
    const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (client.type !== "webauthn.get" || client.challenge !== challenge) return null;
    const signed = new Uint8Array([...s.authenticatorData, ...sha256(s.clientData)]);
    return p256.verify(s.signature, sha256(signed), key.slice(0, 65), { prehash: false }) ? new URL(client.origin).host : null;
  } catch {
    return null; // whatever can't even be read isn't a signature
  }
}

/** The passkey that signed an entry for a smart account on this site, or null. */
function passkeyBehind(e: xdr.SorobanAuthorizationEntry, home: string): ProofCheck["signer"] {
  const c = credentials(e);
  const ids = field(c?.signature, "context_rule_ids");
  if (!c || ids?.type !== "scvVec") return null;
  const rules = (scValToNative(ids) as number[]).map(Number);
  const digest = accountDigest(e, c.signatureExpirationLedger, rules);
  // "" is a plain key, and never a site.
  const by = [...accountSignatures(c.signature)].find(([signer, s]) => home && signedDigest(xdr.ScVal.fromXDR(signer, "base64"), digest, s) === home);
  return by ? { key: by[0], rules } : null;
}

/**
 * The part of `verifyProof` that needs no network. For a smart account it isn't enough: it shows that some passkey
 * approved the chat key, and only the account's contract knows whether that passkey is one of its own.
 */
export function checkProof(p: MessageProof, shown?: Pick<SocialMessage, "id" | "channel" | "author" | "text" | "sticker" | "mentions" | "reply" | "card">): ProofCheck {
  const steps: ProofCheck["steps"] = [];
  const step = (what: string, fn: () => boolean) => {
    let ok = false;
    try {
      ok = fn();
    } catch {
      // Whatever can't even be read doesn't hold.
    }
    steps.push({ ok, what });
  };
  const b = p.signed?.body ?? {};
  if (shown) {
    const said = (m: { channel?: string; text?: string; sticker?: string; replyTo?: number; mentions?: string[] }) => canonical({ channel: m.channel, text: m.text ?? "", sticker: m.sticker, replyTo: m.replyTo, mentions: [...new Set(m.mentions ?? [])] });
    // A card is signed as a reference. The rest of it is the chain's.
    const card = () => !shown.card === !b.card && Object.entries(b.card ?? {}).every(([k, v]) => (shown.card as unknown as Record<string, unknown>)[k] === v);
    step("The message shown is the one that was signed", () => shown.id === p.message && shown.author === p.author && said({ ...shown, replyTo: shown.reply?.id }) === said(b) && card());
  }
  step("The chat key signed these words, for this channel, account and site", () => p.signed.type === "message.send" && checkSignature(p.home, p.author, p.signed));
  let signer: ProofCheck["signer"] = null;
  const mine = () => {
    const list = readEntries(p.approval);
    if (list.length !== 1 || credentialAddress(list[0]) !== p.author) throw new Error("not this account's");
    return list[0];
  };
  step("The account's sign-in names that chat key and this site, and still held when the message was signed", () => {
    const a = webAuthArgs(mine());
    return a.account === p.author && a.chat_key === p.signed.key && a.home_domain === p.home && a.chat_key_scope === "chat" && p.signed.at < Number(a.chat_key_expires);
  });
  if (StrKey.isValidContract(p.author)) step("A passkey signed that sign-in, on this site", () => !!(signer = passkeyBehind(mine(), p.home)));
  else step("The account's own key signed that sign-in", () => signedByServer(mine(), p.author));
  return { ok: steps.every((s) => s.ok), steps, signer };
}

/**
 * Checks that an account wrote a message without trusting the server that says so: both signatures here, and the
 * passkey with testnet. With `shown`, also that the message on screen is the one that was signed. Two limits: a
 * passkey the account has given up since then doesn't count any more, and the time is the one the author's app wrote
 * down (the server had to agree within two minutes, but only its word stands for that).
 */
export async function verifyProof(p: MessageProof, shown?: Parameters<typeof checkProof>[1]): Promise<ProofCheck> {
  const r = checkProof(p, shown);
  if (!StrKey.isValidContract(p.author)) return r;
  const steps = [...r.steps, { ok: !!r.signer && (await holdsKey(p.author, r.signer)), what: "The account's contract on testnet lists that passkey" }];
  return { ...r, ok: steps.every((s) => s.ok), steps };
}

/** Whether the account's contract lists that passkey today. Asks testnet, and throws if testnet doesn't answer. */
export async function holdsKey(account: string, signer: NonNullable<ProofCheck["signer"]>): Promise<boolean> {
  for (const id of new Set(signer.rules)) {
    const op = Operation.invokeContractFunction({ contract: account, function: "get_context_rule", args: [nativeToScVal(id, { type: "u32" })] });
    const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
    const sim = await patient(() => testnet.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim)) throw new Error(`The account didn't say which keys it has: ${sim.error.slice(0, 200)}`);
    const signers = field(sim.result?.retval, "signers");
    if (signers?.type === "scvVec" && signers.vec?.some((s) => s.toXDR("base64") === signer.key)) return true;
  }
  return false;
}

/* ------------------------------------------------ the client */

export interface SocialOptions {
  /** The game server, e.g. `https://…/api`. */
  server: string;
  sessions?: SessionStore;
  fetch?: typeof fetch;
  /** The site this runs on. A browser knows; a script has to say. */
  origin?: string;
}

export interface StreamHandlers {
  onEvent(e: SocialEvent): void;
  /** "live", or "waiting" while it reconnects. */
  onState?(s: "connecting" | "live" | "waiting"): void;
}

type In<K extends ActionName> = SocialActions[K]["in"];
type Out<K extends ActionName> = SocialActions[K]["out"];

export class SocialClient {
  session: SocialSession | null = null;
  private key: ChatKey | null = null;
  private kept: Kept | null = null;
  /** The server's clock minus this one, so a wrong clock can't lock anybody out. */
  private skew = 0;
  private renewing: Promise<void> | null = null;
  private readonly base: string;
  private readonly sessions: SessionStore;
  private readonly fetcher: typeof fetch;
  /** The open stream's name, once it said hello. */
  private stream: string | null = null;
  /** Hears when a call has to wait for a new server's first read of testnet, and when that is over. */
  onStarting: ((yes: boolean) => void) | null = null;
  private waiting = 0;
  private looking: { open: string[]; clash?: string } = { open: [] };

  constructor(private readonly o: SocialOptions) {
    this.base = `${o.server.replace(/\/$/, "")}/social`;
    this.sessions = o.sessions ?? (typeof indexedDB === "undefined" ? memorySessions() : browserSessions());
    this.fetcher = o.fetch ?? ((...a) => fetch(...a));
  }

  /* ---- session ---- */

  /** Picks up the session this browser already has for an account. False if it has to sign in. */
  async restore(account: string): Promise<boolean> {
    const had = await this.sessions.load(account).catch(() => null);
    if (!had || had.session.keyExpiresAt <= Date.now()) return false;
    this.kept = had.kept as Kept;
    this.key = await chatKeyOf(this.kept);
    this.session = had.session;
    return true;
  }

  /** One passkey approval: proves the account and approves a new chat key for this browser. */
  async signIn(account: string, sign: SignEntry): Promise<SocialSession> {
    const kept = await newKept();
    const key = await chatKeyOf(kept);
    const home = new URL(this.o.origin ?? location.origin).host;
    const c = await this.request<SignInChallenge>("GET", `/auth${query({ account, home_domain: home, chat_key: key.publicKey })}`);
    this.skew = c.server_time - Date.now();
    const signed = await sign(openChallenge(c, { account, chatKey: key.publicKey, home }), c.expires_ledger);
    const t = await this.request<{ token: string; token_expires: number }>("POST", "/auth", { authorization_entries: sealChallenge(c, account, signed) });
    const session: SocialSession = { account, home, key: key.publicKey, keyExpiresAt: c.chat_key_expires, token: t.token, tokenExpiresAt: t.token_expires };
    await this.sessions.save(account, { session, kept }).catch(() => undefined); // a private window keeps nothing
    [this.session, this.key, this.kept] = [session, key, kept];
    return session;
  }

  /** Ends this browser's chat key on the server, then forgets it. */
  async signOut(everywhere = false): Promise<void> {
    const s = this.session;
    if (!s) return;
    try {
      await this.act("session.end", { everywhere });
    } finally {
      await this.forget();
    }
  }

  private async forget() {
    const a = this.session?.account;
    this.session = this.key = this.kept = null;
    if (a) await this.sessions.remove(a).catch(() => undefined);
  }

  /* ---- actions ---- */

  private async signed<K extends ActionName>(type: K, body: In<K>): Promise<Signed<K>> {
    if (!this.session || !this.key) throw new SocialError("Sign in to do that.", "SIGN_IN", 401);
    const bare = { type, body, key: this.key.publicKey, at: Date.now() + this.skew, nonce: hex(crypto.getRandomValues(new Uint8Array(16))) };
    return { ...bare, sig: hex(await this.key.sign(signedBytes(this.session.home, this.session.account, bare))) };
  }

  /** Signs an action with the chat key and sends it. */
  async act<K extends ActionName>(type: K, body: In<K>): Promise<Out<K>> {
    const s = await this.signed(type, body);
    try {
      return await this.request<Out<K>>("POST", "/act", s);
    } catch (e) {
      if (!(e instanceof SocialError) || e.code !== "OFFLINE") throw e;
      // The connection broke, so nobody knows whether it arrived. The same signature can't count twice, so ask again.
      try {
        return await this.request<Out<K>>("POST", "/act", s);
      } catch (again) {
        if (again instanceof SocialError && again.code === "REPLAYED" && again.result) return again.result as Out<K>;
        throw again;
      }
    }
  }

  say(channel: string, m: Omit<In<"message.send">, "channel">) {
    return this.act("message.send", {
      channel,
      text: m.text === undefined ? undefined : cleanText(m.text),
      sticker: m.sticker,
      replyTo: m.replyTo,
      mentions: m.mentions?.length ? m.mentions : undefined,
      card: m.card,
    });
  }
  react(id: number, emoji: string, on: boolean) {
    return this.act("message.react", { id, emoji, on });
  }
  post(text: string, call?: In<"post.send">["call"], parent?: number) {
    return this.act("post.send", { text: cleanText(text, SOCIAL_LIMITS.post), call, parent });
  }

  /** Asks the coach about a fight or a room. It costs the server money, so it is for signed-in players, with daily limits. */
  coach(question: string, context: Record<string, unknown> = {}) {
    return this.request<CoachAnswer>("POST", "/coach", { question, context });
  }

  /* ---- small, unsigned: they change nothing anybody could quote you on ---- */

  /** What this tab shows: channels it wants events from (needed for public ones), and the fight it watches. */
  async look(open: string[], clash?: string) {
    this.looking = { open, clash };
    if (this.stream) await this.request<{ ok: true }>("POST", "/look", { stream: this.stream, open, clash });
  }
  typing(channel: string) {
    return this.request<{ ok: true }>("POST", "/typing", { channel });
  }
  /** Marks a channel read up to a message. */
  read(channel: string, upTo: number) {
    return this.request<{ unread: number; mentions: number }>("POST", "/read", { channel, upTo });
  }
  readNotices(upTo: number) {
    return this.request<{ unread: number }>("POST", "/notices/read", { upTo });
  }

  /* ---- reads ---- */

  me() {
    return this.request<Me>("GET", "/me");
  }
  /** Your own limits and what you have used of them today. Change them with `act("play.limits", …)` and `act("play.break", …)`. */
  limits() {
    return this.request<PlayLimits>("GET", "/limits");
  }
  /** Today's three goals and which of them you did. Without an account: none yet. */
  goals() {
    return this.request<Goals>("GET", "/goals");
  }
  /** A party game's table, for whoever may read its channel. */
  party(id: string) {
    return this.request<Party>("GET", `/party/${id}`);
  }
  /** Joins, leaves, says you're ready, starts it (the host, with whoever is ready) or draws your line. */
  partyDo(id: string, move: PartyMove) {
    return this.request<Party>("POST", `/party/${id}`, move);
  }
  /** Newest first page, or the one before `before`, or the one around a quoted message. */
  messages(channel: string, q: { before?: number; around?: number; limit?: number } = {}) {
    return this.request<MessagePage>("GET", `/channels/${encodeURIComponent(channel)}/messages${query(q)}`);
  }
  /** What a message's author signed, for `verifyProof`. Only for messages you may read; the bot's and deleted ones have none. */
  proof(message: number) {
    return this.request<MessageProof>("GET", `/messages/${message}/proof`);
  }
  /** Names, pictures and presence for a list of addresses, up to 100. Those without a profile come back nameless. */
  people(addresses: string[]) {
    return this.request<Person[]>("POST", "/people", { addresses });
  }
  profile(address: string) {
    return this.request<Profile>("GET", `/people/${address}`);
  }
  /** Why a name can't be yours, and one that can. Null when it can. Needs no account, so ask before making one. */
  async whyNot(name: string): Promise<NameNo | null> {
    const a = await this.request<NameNo | { why: null }>("GET", `/name${query({ q: name })}`);
    return a.why === null ? null : a;
  }
  followers(address: string) {
    return this.request<Person[]>("GET", `/people/${address}/followers`);
  }
  following(address: string) {
    return this.request<Person[]>("GET", `/people/${address}/following`);
  }
  /** People who asked to follow you. */
  followRequests() {
    return this.request<Person[]>("GET", "/requests");
  }
  notices(before?: number) {
    return this.request<{ notices: Notice[]; more: boolean }>("GET", `/notices${query({ before })}`);
  }
  squad(id: string) {
    return this.request<SquadServer>("GET", `/squads/${id}`);
  }
  members(id: string) {
    return this.request<SquadMate[]>("GET", `/squads/${id}/members`);
  }
  /** Captain only: the links that still work, without their codes. */
  invites(id: string) {
    return this.request<InviteRecord[]>("GET", `/squads/${id}/invites`);
  }
  /** The squad behind an invite code, before you join it. The code goes in the body, so no log keeps it. */
  invited(code: string) {
    return this.request<{ squad: SquadListing; by: Person; expiresAt: number }>("POST", "/invited", { code });
  }
  /** Squads by real results, best first. */
  discover() {
    return this.request<SquadListing[]>("GET", "/discover");
  }
  /** The size of a fight's ring and how it was won. */
  bout(clash: string) {
    return this.request<Bout>("GET", `/bouts/${clash}`);
  }
  podium() {
    return this.request<Podium>("GET", "/podium");
  }
  feed(q: { before?: number; of?: string; following?: boolean } = {}) {
    return this.request<PostPage>("GET", `/posts${query(q)}`);
  }
  thread(id: number) {
    return this.request<{ post: Post; replies: Post[] }>("GET", `/posts/${id}`);
  }
  search(q: string) {
    return this.request<SearchResult>("GET", `/search${query({ q })}`);
  }
  /** Reads a card's facts from the chain, for a preview before sending. */
  card(ref: CardRef) {
    return this.request<Card>("POST", "/card", { ref });
  }

  /* ---- the stream ---- */

  /**
   * Opens the one live connection and keeps it open: it reconnects, asks for what it missed, and says again what this
   * tab is looking at. Works signed out too, for public channels. `since` is `me().seq`, so nothing falls between the
   * two. Returns a function that closes it. After signing in or out, close it and listen again.
   */
  listen(h: StreamHandlers, since?: number): () => void {
    const stop = new AbortController();
    let last = since === undefined ? undefined : String(since);
    let wait = 0;
    const loop = async () => {
      while (!stop.signal.aborted) {
        h.onState?.(wait ? "waiting" : "connecting");
        if (wait) await sleep(wait * (0.75 + Math.random() / 2), stop.signal);
        if (stop.signal.aborted) return;
        try {
          if (this.session) await this.fresh();
          const quiet = new AbortController();
          const off = () => quiet.abort();
          stop.signal.addEventListener("abort", off, { once: true });
          // The server speaks at least every 20 s. A connection that says nothing for 45 s is dead, whatever it claims.
          let timer = setTimeout(off, 45_000);
          try {
            // Public channels are named here too, so that what was missed in them comes as well.
            const open = this.looking.open.filter((id) => /^(room|clash|royale):/.test(id)).join(",");
            const res = await this.fetcher(`${this.base}/events${query({ open: open || undefined, clash: this.looking.clash })}`, {
              headers: { Accept: "text/event-stream", ...this.bearer(), ...(last ? { "Last-Event-ID": last } : {}) },
              signal: quiet.signal,
              cache: "no-store",
            });
            if (!res.ok || !res.body) throw await problem(res);
            for await (const e of frames(res.body, () => {
              clearTimeout(timer);
              timer = setTimeout(off, 45_000);
            })) {
              if (e.id) last = e.id;
              const event = JSON.parse(e.data) as SocialEvent;
              if (event.type === "hello") {
                this.stream = event.stream;
                this.skew = event.serverTime - Date.now();
                last ??= String(event.seq);
                wait = 0;
                h.onState?.("live");
                void this.look(this.looking.open, this.looking.clash).catch(() => undefined);
              }
              if (event.type === "signed_out") {
                await this.forget();
                last = undefined;
              }
              h.onEvent(event);
            }
          } finally {
            clearTimeout(timer);
            stop.signal.removeEventListener("abort", off);
            this.stream = null;
          }
        } catch (e) {
          if (e instanceof SocialError && (e.code === "KEY_EXPIRED" || e.code === "SIGN_IN")) {
            const why = e.message;
            await this.forget();
            last = undefined;
            h.onEvent({ type: "signed_out", why });
          }
        }
        wait = Math.min(30_000, wait ? wait * 2 : 1_000);
      }
    };
    void loop();
    return () => stop.abort();
  }

  /* ---- requests ---- */

  /**
   * A route of the game server outside /social that asks who is there, like a squad's votes: `/squads/3/proposals`.
   * Says who only if somebody is signed in. The server refuses what it can't do without.
   */
  game<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    return this.request<T>(method, path, body, this.base.slice(0, -"/social".length));
  }

  private bearer(): Record<string, string> {
    return this.session ? { Authorization: `Bearer ${this.session.token}` } : {};
  }

  /** A token that is good for at least another half minute. */
  private async fresh(force = false): Promise<void> {
    const s = this.session;
    if (!s || (!force && s.tokenExpiresAt - (Date.now() + this.skew) > 30_000)) return;
    this.renewing ??= (async () => {
      const t = await this.send<Out<"session.renew">>("POST", "/auth/renew", await this.signed("session.renew", {})).catch(async (e) => {
        if (e instanceof SocialError && (e.code === "KEY_EXPIRED" || e.code === "SIGN_IN")) await this.forget();
        throw e;
      });
      this.session = { ...s, ...t };
      await this.sessions.save(s.account, { session: this.session, kept: this.kept }).catch(() => undefined);
    })().finally(() => (this.renewing = null));
    await this.renewing;
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown, base = this.base): Promise<T> {
    if (!path.startsWith("/auth")) await this.fresh();
    try {
      return await this.send<T>(method, path, body, base);
    } catch (e) {
      if (!(e instanceof SocialError)) throw e;
      if (e.code === "TOKEN_EXPIRED") await this.fresh(true);
      // A server that restarted leaves dead connections behind. Reading again is safe; `act` sees to its own.
      else if (e.code !== "OFFLINE" || method !== "GET") throw e;
      return this.send<T>(method, path, body, base);
    }
  }

  /**
   * One call. A server that was just set up reads testnet once before it answers, which takes seconds: it does nothing
   * with a call until then and says so, and the call waits.
   */
  private async send<T>(method: "GET" | "POST", path: string, body?: unknown, base = this.base): Promise<T> {
    const end = Date.now() + STARTING_MS;
    let waits = false;
    try {
      for (;;)
        try {
          return await this.once<T>(method, path, body, base);
        } catch (e) {
          if (!(e instanceof SocialError) || e.code !== "STARTING" || Date.now() > end) throw e;
          if (!waits && !this.waiting++) this.onStarting?.(true);
          waits = true;
          await new Promise((ok) => setTimeout(ok, (e.retryAfter ?? 1) * 1000));
        }
    } finally {
      if (waits && !--this.waiting) this.onStarting?.(false);
    }
  }
  private async once<T>(method: "GET" | "POST", path: string, body: unknown, base: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetcher(base + path, {
        method,
        headers: { ...this.bearer(), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(this.o.origin && typeof window === "undefined" ? { Origin: this.o.origin } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
    } catch {
      throw new SocialError("The game server isn't answering. Check your connection and try again.", "OFFLINE");
    }
    if (!res.ok) throw await problem(res);
    return (await res.json()) as T;
  }
}

const query = (q: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v === undefined || v === false ? [] : [[k, String(v)]])));
  return p.size ? `?${p}` : "";
};

/** How long a call waits for a server's first read of testnet before it gives up and says why. */
const STARTING_MS = 60_000;

async function problem(res: Response): Promise<SocialError> {
  const b = (await res.json().catch(() => null)) as { error?: string; code?: SocialErrorCode; retryAfter?: number; result?: unknown } | null;
  return new SocialError(b?.error ?? `The game server answered ${res.status}.`, b?.code ?? "INTERNAL", res.status, b?.retryAfter, b?.result);
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok) => {
    const done = () => (clearTimeout(t), signal.removeEventListener("abort", done), ok());
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

/** Server-sent events out of a response body. `alive` is told about every chunk, pings included. */
export async function* frames(body: ReadableStream<Uint8Array>, alive: () => void = () => undefined): AsyncGenerator<{ id?: string; data: string }> {
  const reader = body.getReader();
  const text = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      alive();
      rest += text.decode(value, { stream: true });
      const parts = rest.split("\n\n");
      rest = parts.pop()!;
      for (const p of parts) {
        let id: string | undefined;
        const data: string[] = [];
        for (const line of p.split("\n")) {
          if (line.startsWith("id: ")) id = line.slice(4);
          else if (line.startsWith("data: ")) data.push(line.slice(6));
        }
        if (data.length) yield { id, data: data.join("\n") };
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
