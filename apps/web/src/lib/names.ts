/**
 * Who is who. The social server gives names in batches: whatever a screen names is asked for once, and again later.
 * A name you picked but haven't signed for yet stays in this browser, and only you see it.
 */
import type { NameNo } from "@dohyo/sdk";
import { useSyncExternalStore } from "react";
import { social } from "./social-client";

const AGAIN = 5 * 60_000;
const SOON = 10_000;
const known = new Map<string, string>();
/** The picture each of them chose, by its id in art.ts. Empty is their address's own. */
const faces = new Map<string, string>();
const asked = new Map<string, number>();
const wanted = new Set<string>();
const subs = new Set<() => void>();
let all: Record<string, string> = {};
let timer: ReturnType<typeof setTimeout> | null = null;

const key = (a: string) => `agon:name:${a}`;
/** The name picked in this browser that no signature has made public yet. */
export const unsigned = (a: string) => localStorage.getItem(key(a)) ?? "";
export function pick(a: string, name: string) {
  localStorage.setItem(key(a), name);
  changed();
}

function changed() {
  all = Object.fromEntries([...known].filter(([, n]) => n));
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
    if (p.name) known.set(p.address, p.name);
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
export const useKnownNames = () => useSyncExternalStore(subscribe, () => all);
/** The picture somebody chose, or nothing while they haven't. */
export const usePicture = (a?: string | null) => useSyncExternalStore(subscribe, () => (a ? faces.get(a) : undefined));
/** Your own name: the signed one, or the one waiting for its signature. */
export function useMyName(a: string | null): string {
  const names = useKnownNames();
  if (!a) return "";
  if (!names[a]) want(a);
  return names[a] || unsigned(a);
}
