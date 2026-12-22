/**
 * Everybody who stands in the ring, as cut-outs by scripts/fighter-belts.py: one file per pose and belt, facing right,
 * with the feet on the lower edge, all poses of one fighter at one scale. The app turns the second corner around.
 */
import { houseName } from "./lib/demo";

/** `lost` flies out of the ring, `sit` is the same fighter afterwards, taking it well. */
export const POSES = ["ready", "push", "win", "lost", "sit"] as const;
export type Pose = (typeof POSES)[number];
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
/** The poses that are drawn. */
export const DRAWN: Record<string, readonly Pose[]> = {
  hana: ["ready", "push", "win", "lost", "sit"],
  goro: ["ready", "push", "win", "lost", "sit"],
  mimi: ["ready", "push", "win", "lost"],
  sen: ["ready", "push", "win", "lost"],
  leo: ["ready", "push", "win", "lost"],
  taku: ["ready", "push", "win", "lost"],
  kaji: ["ready", "push", "win", "lost", "sit"],
  iwao: ["ready", "push", "win", "lost"],
};

/** One fighter of a bout: an address per pose. A pose that isn't drawn yet is missing; `ready` is always there. */
export interface Wrestler {
  /** "hana": whose drawing it is, never the player's name. */
  drawing: string;
  belt: Belt;
  ready: string;
  push?: string;
  win?: string;
  lost?: string;
  sit?: string;
  /** The round picture in the same belt. */
  face: string;
}
export const GROUNDS = ["", "-sea", "-stone"] as const;
const wrestler = (drawing: string, belt: Belt): Wrestler => ({
  drawing,
  belt,
  ...(Object.fromEntries(DRAWN[drawing].map((p) => [p, `/art/fighters/${drawing}-${p}${belt}.webp`])) as { ready: string }),
  face: `/art/fighters/${drawing}-face${belt}.webp`,
});

/** FNV-1a, mixed once more so the low digits spread evenly. */
export const hash = (s: string) => {
  let h = [...s].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** A picture's id, as a profile keeps it: a fighter, the belt they wear and the ground of the round picture. "marble" is the white belt. */
const PICTURE = /^f([1-6])(-gold|-marble)?(-sea|-stone)?$/;
export const LOOKS = ["", "-gold", "-marble"].flatMap((c) => GROUNDS.map((g) => `${c}${g}`));
/** The picture that follows from an address, so nobody has to choose. */
export function pictureOf(address: string) {
  const h = hash(address);
  return `f${(h % PLAYABLE.length) + 1}${LOOKS[Math.floor(h / PLAYABLE.length) % LOOKS.length]}`;
}
/** The fighter of a picture, for the picker: as they would stand in the ring. */
export function asDrawn(picture: string): Wrestler {
  const [, n, c] = PICTURE.exec(picture)!;
  return wrestler(PLAYABLE[Number(n) - 1][0], c === "-gold" ? "-gold" : c ? "-white" : "");
}
/** Somebody's round picture: a house bot's own, the one they chose, or the one their address gives them. */
export function faceOf(address?: string | null, picture = "") {
  const bot = houseName(address)?.toLowerCase();
  if (bot) return `/art/fighters/${DRAWN[bot] ? bot : "iwao"}-face.webp`;
  const [, n, c, g] = PICTURE.exec(picture) ?? PICTURE.exec(pictureOf(address ?? ""))!;
  return `/art/fighters/${PLAYABLE[Number(n) - 1][0]}-face${c === "-marble" ? "-white" : (c ?? "")}${g ?? ""}.webp`;
}

/** Whose drawing somebody fights as, and the belt they asked for. Only a gold or a white one is a wish: cyan is what everybody starts with. */
function castOf(address: string, picture = ""): { drawing: string; wish?: Belt } {
  const bot = houseName(address)?.toLowerCase();
  // Kashi and Sugi stand in the ring as Iwao until they are drawn.
  if (bot) return { drawing: DRAWN[bot] ? bot : "iwao" };
  const chosen = PICTURE.exec(picture);
  if (!chosen) return { drawing: PLAYABLE[hash(address) % PLAYABLE.length][0] };
  return { drawing: PLAYABLE[Number(chosen[1]) - 1][0], wish: chosen[2] === "-gold" ? "-gold" : chosen[2] ? "-white" : undefined };
}

/**
 * The two of a bout, never in the same belt, because the belt says which side is which. `pictures` are the ones the two
 * chose for their profiles (`usePicture`). A chosen gold or white belt stays and the other side changes; if both chose the
 * same one, the first corner keeps it. `b` is null while nobody stands there.
 */
export function pairOf(a: string, b?: string | null, pictures: { a?: string; b?: string } = {}): { a: Wrestler; b: Wrestler | null } {
  const [one, two] = [castOf(a, pictures.a), b ? castOf(b, pictures.b) : null];
  const mine = one.wish ?? "";
  const theirs = two?.wish ?? "-white";
  return { a: wrestler(one.drawing, mine), b: two && wrestler(two.drawing, theirs !== mine ? theirs : mine === "-white" ? "-gold" : "-white") };
}
