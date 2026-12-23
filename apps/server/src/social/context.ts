/** What every part of the social server works with, and the questions more than one of them asks. */
import { StrKey } from "@stellar/stellar-sdk";
import { BUILTIN_CHANNELS, cleanText, type Person, type Presence, type SquadRole } from "@dohyo/sdk";
import type { Bouts } from "./bouts.ts";
import type { Bus } from "./bus.ts";
import type { Db } from "./db.ts";
import { refuse } from "./errors.ts";
import type { Facts, Feed } from "./facts.ts";
import type { Limits } from "./limits.ts";
import { imitates, oneAlphabet } from "./names.ts";
import type { Parties } from "./party.ts";
import type { PlayBook } from "./play.ts";
import type { SignIn } from "./sign-in.ts";
import type { Proposal } from "../store.ts";

export interface Context {
  db: Db;
  facts: Facts;
  /** Null in tests without a network: what isn't known then can't be checked, and says so. */
  feed: Feed | null;
  sign: SignIn;
  bus: Bus;
  limits: Limits;
  /** What players set as their own most. */
  play: PlayBook;
  /** The games squads play from their channels. */
  parties: Parties;
  /** How the fights were won. */
  bouts: Bouts;
  /** The house's own fighters, by address. */
  house: () => Map<string, string>;
  /** The squads' signing inbox. It lives in the server's other store. */
  votes: () => Proposal[];
}

/** What an action does, once everything that needs the network has been read. Runs in one database transaction. */
export type Commit<T> = () => T;

/* ---- input ---- */

export const isAccount = (a: unknown): a is string => typeof a === "string" && (StrKey.isValidContract(a) || StrKey.isValidEd25519PublicKey(a));
export const account = (a: unknown): string => (isAccount(a) ? a : refuse("BAD_INPUT", "That isn't a Stellar account."));
export const count = (n: unknown, what: string): number => (Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : refuse("BAD_INPUT", `${what} is a number.`));
export const chainId = (id: unknown, what: string): string => (typeof id === "string" && /^[1-9]\d{0,11}$/.test(id) ? id : refuse("BAD_INPUT", `${what} is a number.`));
export const yes = (b: unknown): boolean => (typeof b === "boolean" ? b : refuse("BAD_INPUT", "Say true or false."));

/** Refuses a body with fields nobody asked for, so nothing unread gets signed and kept. */
export function only(body: object, fields: readonly string[]) {
  const extra = Object.keys(body).find((k) => !fields.includes(k));
  if (extra !== undefined) refuse("BAD_INPUT", `Unknown field: ${extra.slice(0, 40)}.`);
}
/** Text exactly as the shared rules leave it. The client cleans before it signs, so anything else didn't come from it. */
export function text(v: unknown, max: number, what: string): string {
  if (typeof v !== "string") return refuse("BAD_INPUT", `${what} is missing.`);
  if (Array.from(v).length > max) return refuse("BAD_INPUT", `${what} can have ${max} characters at most.`);
  if (cleanText(v, max) !== v) return refuse("BAD_INPUT", `${what} has characters that can't be shown.`);
  return v;
}
/** An id of a picture or sticker in the app's own set. */
export const art = (v: unknown, what: string): string => (typeof v === "string" && /^(?:[a-z0-9-]{1,32}(?:\/[a-z0-9-]{1,32})?)?$/.test(v) ? v : refuse("BAD_INPUT", `${what} isn't one of the app's own.`));

/* ---- people ---- */

interface PersonRow {
  address: string;
  name: string;
  picture: string;
  private: number;
}

export function nameOf(x: Context, address: string): string {
  const house = x.house().get(address);
  if (house) return house;
  const own = x.db.get<{ name: string }>("SELECT name FROM people WHERE address = ?", address)?.name;
  if (own) return own;
  // The name they signed when they took a seat in a squad.
  for (const id of x.facts.keysOf(address)) {
    const m = x.facts.squads.get(id)?.members.find((y) => y.address === address);
    // Anybody can sign "Iwao (house bot)" there. Only the house's own accounts, above, may be called that.
    if (m?.name) return oneAlphabet(m.name) && !imitates(x, m.name.replace(/ \(house bot\)$/, "")) ? m.name : "";
  }
  return x.facts.squadOfVault(address)?.name ?? "";
}

export function person(x: Context, address: string, viewer: string | null): Person {
  const p = x.db.get<PersonRow>("SELECT address, name, picture, private FROM people WHERE address = ?", address);
  const out: Person = { address, name: nameOf(x, address), picture: p?.picture ?? "" };
  if (x.house().has(address)) out.house = true;
  const presence = viewer && maySee(x, viewer, address) ? presenceOf(x, address) : undefined;
  if (presence) out.presence = presence;
  return out;
}

export function presenceOf(x: Context, address: string): Presence {
  const fight = x.facts.fightOf(address);
  if (fight) return { state: "fighting", clash: fight.id };
  const here = x.bus.here(address);
  if (!here.length) return { state: "offline" };
  const clash = here.filter((c) => c.clash).at(-1)?.clash;
  return clash ? { state: "watching", clash } : { state: "online" };
}

export const blocks = (x: Context, who: string, whom: string) => !!x.db.get("SELECT 1 FROM blocks WHERE who = ? AND whom = ?", who, whom);
/** Either way round. */
export const apart = (x: Context, a: string, b: string) => blocks(x, a, b) || blocks(x, b, a);
export const mutes = (x: Context, who: string, what: string) => !!x.db.get("SELECT 1 FROM mutes WHERE who = ? AND what = ?", who, what);
export const follows = (x: Context, who: string, whom: string) => !!x.db.get("SELECT 1 FROM follows WHERE who = ? AND whom = ? AND state = 'following'", who, whom);
const isPrivate = (x: Context, address: string) => !!x.db.get("SELECT 1 FROM people WHERE address = ? AND private = 1", address);

/** Whether a private profile's posts, fights and presence are open to somebody. */
export function knows(x: Context, viewer: string | null, address: string): boolean {
  if (viewer === address) return true;
  if (viewer && blocks(x, address, viewer)) return false;
  return !isPrivate(x, address) || (!!viewer && follows(x, viewer, address));
}
/** Who gets to know that somebody is here: themselves, squadmates, followers they accept, and people they talk with. */
export function maySee(x: Context, viewer: string, address: string): boolean {
  if (viewer === address) return true;
  if (apart(x, viewer, address)) return false;
  if (follows(x, viewer, address)) return true;
  const mine = squadsOf(x, viewer);
  if (squadsOf(x, address).some((s) => mine.includes(s))) return true;
  return !!x.db.get("SELECT 1 FROM dms WHERE state = 'open' AND ((a = ? AND b = ?) OR (a = ? AND b = ?))", viewer, address, address, viewer);
}

/* ---- squads ---- */

/** Keyholders come from the chain, friends from this server. The founder is the captain. */
export function roleIn(x: Context, squad: string, who: string | null): SquadRole | null {
  const s = x.facts.squads.get(squad);
  if (!s || !who) return null;
  if (s.members.some((m) => m.address === who)) return s.founder === who ? "captain" : "keyholder";
  return x.db.get("SELECT 1 FROM friends WHERE squad = ? AND who = ?", squad, who) ? "friend" : null;
}
export function squadsOf(x: Context, who: string): string[] {
  const friend = x.db.all<{ squad: string }>("SELECT squad FROM friends WHERE who = ?", who).map((r) => r.squad);
  return [...new Set([...x.facts.keysOf(who), ...friend])].filter((id) => x.facts.squads.has(id)).sort((a, b) => Number(a) - Number(b));
}
export function membersOf(x: Context, squad: string): string[] {
  const keys = x.facts.squads.get(squad)?.members.map((m) => m.address) ?? [];
  return [...new Set([...keys, ...x.db.all<{ who: string }>("SELECT who FROM friends WHERE squad = ?", squad).map((r) => r.who)])];
}
export const isBuiltin = (slug: string) => (BUILTIN_CHANNELS as readonly string[]).includes(slug);
