/** Whose drawing somebody fights as, and in which belt. The ring and the server's pictures follow the same rules. */

/** As drawn (cyan), gold and white. The first is the first corner's, the last the second's, unless they chose another. */
export const BELTS = ["", "-gold", "-white"] as const;
export type Belt = (typeof BELTS)[number];

/** The six a player can be. The id a profile keeps is the place in this list, so the order stays. */
export const PLAYABLE = [
  ["hana", "Hana"],
  ["goro", "Goro"],
  ["mimi", "Mimi"],
  ["sen", "Old Sen"],
  ["leo", "Leo"],
  ["taku", "Taku"],
] as const;
/** The house's own, by their names. */
export const HOUSE_DRAWN = ["iwao", "kashi", "sugi"] as const;

/** The first season keeps the names it was played with. They are the same three accounts, so the app says today's. */
const TODAY: Record<string, string> = { Talos: "Iwao", Milon: "Kashi", Atalanta: "Sugi" };
export const botToday = (name: string) => TODAY[name] ?? name;

/** FNV-1a, mixed once more so the low digits spread evenly. */
export const hash = (s: string) => {
  let h = [...s].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** A picture's id, as a profile keeps it: a fighter, the belt they wear and the ground of the round picture. "marble" is the white belt. */
export const PICTURE = /^f([1-6])(-gold|-marble)?(-sea|-stone)?$/;

export interface Cast {
  drawing: string;
  /** Only a gold or a white belt is a wish: cyan is what everybody starts with. */
  wish?: Belt;
}
/** `bot`: the house bot's name, if the address is one's. One there is no drawing of stands there as Iwao. */
export function castOf(address: string, picture = "", bot?: string): Cast {
  const own = bot?.toLowerCase();
  if (own) return { drawing: HOUSE_DRAWN.some((d) => d === own) ? own : "iwao" };
  const chosen = PICTURE.exec(picture);
  if (!chosen) return { drawing: PLAYABLE[hash(address) % PLAYABLE.length][0] };
  return { drawing: PLAYABLE[Number(chosen[1]) - 1][0], wish: chosen[2] === "-gold" ? "-gold" : chosen[2] ? "-white" : undefined };
}
/** The belts of the two in a bout, never the same, because the belt says which side is which. If both want the same one, the first corner keeps it. */
export function beltsOf(a: Cast, b?: Cast | null): [Belt, Belt] {
  const mine = a.wish ?? "";
  const theirs = b?.wish ?? "-white";
  return [mine, theirs !== mine ? theirs : mine === "-white" ? "-gold" : "-white"];
}
