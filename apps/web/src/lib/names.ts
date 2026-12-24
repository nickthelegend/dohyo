/**
 * Who is who. The social server gives names in batches: whatever a screen names is asked for once, and again later.
 * A name you picked stays in this browser until your passkey signs something. It goes along with that, and then
 * everybody sees it. Until then only you do.
 */
import { credentialAddress, nameNonce, withName, type NameNo, type Named, type Tx } from "@dohyo/sdk";
import { xdr } from "@stellar/stellar-sdk";
import { useSyncExternalStore } from "react";
import { social } from "./social-client";

const AGAIN = 5 * 60_000;
const SOON = 10_000;
/** How often somebody was asked for and had no name. A new player's comes a moment after their first fight does. */
const nameless = new Map<string, number>();
const known = new Map<string, string>();
/** The picture each of them chose, by its id in art.ts. Empty is their address's own. */
const faces = new Map<string, string>();
const asked = new Map<string, number>();
const wanted = new Set<string>();
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

const KEY = "agon:name:";
const key = (a: string) => `${KEY}${a}`;
/** What was picked in this browser and isn't public yet, for every account in it. */
function picked(): Record<string, string> {
  try {
    return Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).flatMap((k) => (k.startsWith(KEY) && localStorage.getItem(k) ? [[k.slice(KEY.length), localStorage.getItem(k)!]] : [])));
  } catch {
    return {}; // storage blocked
  }
}
let all = picked();
/** The name picked in this browser that no signature has made public yet. */
export const unsigned = (a: string) => localStorage.getItem(key(a)) ?? "";
export function pick(a: string, name: string) {
  localStorage.setItem(key(a), name);
  changed();
}

function changed() {
  all = { ...picked(), ...Object.fromEntries([...known].filter(([, n]) => n)) };
  for (const f of subs) f();
}
/** A name, and the picture that goes with it, as the server just said them on a message or a profile. */
export function noteName(a: string, name: string, picture?: string) {
  if (name && localStorage.getItem(key(a)) !== null) localStorage.removeItem(key(a));
  if (!a || (known.get(a) === name && (picture === undefined || faces.get(a) === picture))) return;
  known.set(a, name);
  if (picture !== undefined) faces.set(a, picture);
  asked.set(a, Date.now());
  changed();
}

async function ask() {
  timer = null;
  const list = [...wanted].slice(0, 100);
  for (const a of list) {
    wanted.delete(a);
    asked.set(a, Date.now());
  }
  if (wanted.size) timer = setTimeout(() => void ask(), 50);
  const people = await social.people(list).catch(() => null);
  // No answer isn't "no name": the screens ask again in a few seconds, not in five minutes.
  if (!people) return list.forEach((a) => asked.set(a, Date.now() - AGAIN + SOON));
  let news = false;
  for (const p of people) {
    if (p.name) known.set(p.address, p.name), nameless.delete(p.address);
    else {
      const times = nameless.get(p.address) ?? 0;
      nameless.set(p.address, times + 1);
      asked.set(p.address, Date.now() - AGAIN + Math.min(AGAIN, SOON * 2 ** times));
    }
    if (p.picture !== (faces.get(p.address) ?? "")) faces.set(p.address, p.picture);
    news ||= !!(p.name || p.picture);
  }
  if (news) changed();
}
/** Asks for a name, together with the others this screen needs. */
export function want(a: string) {
  if (wanted.has(a) || Date.now() - (asked.get(a) ?? 0) < AGAIN) return;
  wanted.add(a);
  timer ??= setTimeout(() => void ask(), 30);
}
/** One name now, for something that keeps it for good. */
export async function nameFor(a: string): Promise<string> {
  const had = known.get(a);
  if (had) return had;
  const [p] = await social.people([a]).catch(() => []);
  if (p?.name) noteName(a, p.name, p.picture);
  return p?.name || unsigned(a);
}

/**
 * Why a new player can't be called that, and a free name like it. Null when they can, and when the server doesn't say
 * within two seconds: then the first sign-in decides.
 */
export const nameNo = (name: string): Promise<NameNo | null> => Promise.race([social.whyNot(name).catch(() => null), new Promise<null>((r) => setTimeout(r, 2_000, null))]);

const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
/** Every name this page can write now. */
export const namesNow = () => all;
export const useKnownNames = () => useSyncExternalStore(subscribe, namesNow);
/** The picture somebody chose, or nothing while they haven't. */
export const usePicture = (a?: string | null) => useSyncExternalStore(subscribe, () => (a ? faces.get(a) : undefined));
/** Your own name: the signed one, or the one waiting for its signature. */
export function useMyName(a: string | null): string {
  const names = useKnownNames();
  if (!a) return "";
  if (!known.get(a)) want(a);
  return names[a] || unsigned(a);
}

/* ---- a picked name on its way to everybody ---- */

/** Names inside signatures that are on their way to the relay, by the nonce that stands for them. */
const onTheWay = new Map<string, Named>();
const nonceOf = (e: xdr.SorobanAuthorizationEntry) => {
  const c = e.credentials;
  return c.type === "sorobanCredentialsAddress" ? String(c.address.nonce) : c.type === "sorobanCredentialsAddressV2" ? String(c.addressV2.nonce) : "";
};
/** Puts the picked name into what the passkey is about to sign, so that it needs no prompt of its own (named.ts in the SDK). */
export function carry(tx: Tx<unknown>, a: string) {
  const name = unsigned(a);
  const auth = name ? tx.simulationData.result.auth : [];
  const at = auth.findIndex((e) => credentialAddress(e) === a);
  if (at < 0) return;
  const named = { name, salt: [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("") };
  const mine = withName(auth[at], a, named);
  if (!mine) return;
  auth[at] = mine;
  onTheWay.set(String(nameNonce(a, named)), named);
}
/** The name that these signed entries were made for, for the relay to check. */
export const carriedBy = (auth: string[]): Named | undefined => auth.map((a) => onTheWay.get(nonceOf(xdr.SorobanAuthorizationEntry.fromXDR(a, "base64")))).find(Boolean);
/** After a signature carried it: what the account is called now, or why it can't be. Without an answer the next signature tries again. */
export async function arrived(a: string): Promise<string | null> {
  const name = unsigned(a);
  if (!name) return null;
  const [p] = (await social.people([a]).catch(() => null)) ?? [];
  if (p?.name) return noteName(a, p.name, p.picture), null;
  const no = p && (await nameNo(name));
  if (!no) return null;
  // You see yourself as the others do.
  localStorage.removeItem(key(a));
  changed();
  return `${no.why} Until you pick another one under You, others see your address.`;
}
