/**
 * Who is a house bot, as the Season contract's register says it: that holds even when our server is down, and for any
 * server's bots. Whoever a screen shows is asked for, so an old fight and a profile opened by its
 * link say "Bot" too, and not only what was played last.
 */
import { useSyncExternalStore } from "react";
import { agon } from "./arena";
import { houseName, noteHouse } from "./demo";

/** As many addresses as one read of the register takes. */
const MANY = 40;
const asked = new Set<string>();
const wanted = new Set<string>();
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let learned = 0;

async function ask() {
  timer = null;
  const list = [...wanted].slice(0, MANY);
  for (const a of list) {
    wanted.delete(a);
    asked.add(a);
  }
  if (wanted.size) timer = setTimeout(() => void ask(), 50);
  try {
    const names = await agon.season.houseNames(list);
    list.forEach((a, i) => names[i] && noteHouse(a, names[i]!));
    if (!names.some(Boolean)) return;
    learned++;
    for (const f of subs) f();
  } catch {
    // Nobody answered. Whoever is still on the screen in a moment is asked for again.
    setTimeout(() => list.forEach((a) => asked.delete(a)), 5_000);
  }
}
/** Asks whether this account is a house bot, together with the others this screen shows. Bots have plain keys, so only those are asked for. */
export function wantKind(a?: string | null) {
  if (!a?.startsWith("G") || asked.has(a) || wanted.has(a) || houseName(a)) return;
  wanted.add(a);
  timer ??= setTimeout(() => void ask(), 30);
}

const people = new Set<string>();
/** Those of them that are house bots, for a list where none may stand. It fails when the register can't be read. */
export async function botsAmong(who: string[]): Promise<Set<string>> {
  const list = who.filter((a) => a.startsWith("G") && !people.has(a) && !houseName(a));
  for (let i = 0; i < list.length; i += MANY) {
    const part = list.slice(i, i + MANY);
    (await agon.season.houseNames(part)).forEach((name, n) => (name ? noteHouse(part[n], name) : people.add(part[n])));
  }
  return new Set(who.filter((a) => houseName(a)));
}

const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
/** Changes whenever somebody turned out to be a bot. */
export const useLearned = () => useSyncExternalStore(subscribe, () => learned);
