/**
 * Stickers and emoji for every chat. A sticker travels as "pack/name", and both packs are the game's own art. The emoji
 * list is emojibase-data (MIT) as Clashy prepared it, and `jumbo` and `backspace` are Clashy's too (projects/clashy).
 */
import { ART, STICKERS } from "../art";

export interface Sticker {
  id: string;
  name: string;
  src: string;
  tags: string;
}
export const PACKS: { key: string; name: string; list: Sticker[] }[] = STICKERS.map(({ key, name: pack, list }) => ({
  key,
  name: pack,
  list: list.map(([name, slot, tags, id]) => ({ id: `${key}/${id ?? name.toLowerCase().replace(/ /g, "-")}`, name, src: ART[slot], tags: `${name.toLowerCase()} ${tags}` })),
}));
const BY_ID = new Map(PACKS.flatMap((p) => p.list.map((s) => [s.id, s] as const)));
export const stickerById = (id: string) => BY_ID.get(id);
export const findStickers = (q: string) => PACKS.flatMap((p) => p.list).filter((s) => s.tags.includes(q.trim().toLowerCase()));

export interface EmojiGroup {
  key: string;
  name: string;
  list: [emoji: string, name: string, tags: string][];
}
/** 128 KB, so it loads when the keyboard opens. */
export const emojiGroups = () => import("./emoji.json").then((m) => m.default as unknown as EmojiGroup[]);

// One emoji: a pictograph (or a flag pair, or a keycap) with its variation selector, skin tone and ZWJ joins.
const ONE = "(?:\\p{Extended_Pictographic}|[\\u{1F1E6}-\\u{1F1FF}]{2}|[#*0-9]\\uFE0F?\\u20E3)(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}])*(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}])*)*";
const ONE_RE = new RegExp(ONE, "gu");
const ONLY_RE = new RegExp(`^(?:\\s*${ONE})+\\s*$`, "u");
/** One to three emoji and nothing else are shown big. Returns how many, 0 for a normal message. */
export function jumbo(text: string): number {
  const t = text.trim();
  if (!t || t.length > 48 || !ONLY_RE.test(t)) return 0;
  const n = t.match(ONE_RE)?.length ?? 0;
  return n <= 3 ? n : 0;
}

/** Recently used and favourite ones, on this device only. */
type List = "emoji" | "stickers" | "favs";
const keyOf = (l: List) => `agon:chat:${l}`;
export function remembered(l: List): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(keyOf(l)) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function remember(l: List, x: string, max = 24) {
  try {
    localStorage.setItem(keyOf(l), JSON.stringify([x, ...remembered(l).filter((y) => y !== x)].slice(0, max)));
  } catch {
    /* storage blocked */
  }
}
export function toggleFav(id: string): string[] {
  const now = remembered("favs");
  const next = now.includes(id) ? now.filter((x) => x !== id) : [id, ...now];
  try {
    localStorage.setItem(keyOf("favs"), JSON.stringify(next));
  } catch {
    /* storage blocked */
  }
  return next;
}
