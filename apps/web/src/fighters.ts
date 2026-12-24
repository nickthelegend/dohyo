/**
 * Everybody who stands in the ring, as cut-outs by scripts/fighter-belts.py: one file per pose and belt, facing right,
 * with the feet on the lower edge, all poses of one fighter at one scale. The app turns the second corner around.
 */
import { PICTURE, PLAYABLE, beltsOf, castOf, hash, type Belt } from "@dohyo/sdk";
import { houseName } from "./lib/demo";

export { BELTS, PLAYABLE, type Belt } from "@dohyo/sdk";

/** `lost` flies out of the ring, `sit` is the same fighter afterwards, taking it well. */
export const POSES = ["ready", "push", "win", "lost", "sit"] as const;
export type Pose = (typeof POSES)[number];

/** The poses that are drawn. */
export const DRAWN: Record<string, readonly Pose[]> = {
  hana: POSES,
  goro: POSES,
  mimi: POSES,
  sen: POSES,
  leo: POSES,
  taku: POSES,
  kaji: POSES,
  iwao: POSES,
  kashi: POSES,
  sugi: POSES,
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
export const wrestler = (drawing: string, belt: Belt): Wrestler => ({
  drawing,
  belt,
  ...(Object.fromEntries(DRAWN[drawing].map((p) => [p, `/art/fighters/${drawing}-${p}${belt}.webp`])) as { ready: string }),
  face: `/art/fighters/${drawing}-face${belt}.webp`,
});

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

/**
 * The two of a bout, never in the same belt, because the belt says which side is which. `pictures` are the ones the two
 * chose for their profiles (`usePicture`). A chosen gold or white belt stays and the other side changes; if both chose the
 * same one, the first corner keeps it. `b` is null while nobody stands there.
 */
export function pairOf(a: string, b?: string | null, pictures: { a?: string; b?: string } = {}): { a: Wrestler; b: Wrestler | null } {
  const [one, two] = [castOf(a, pictures.a, houseName(a)), b ? castOf(b, pictures.b, houseName(b)) : null];
  const [mine, theirs] = beltsOf(one, two);
  return { a: wrestler(one.drawing, mine), b: two && wrestler(two.drawing, theirs) };
}
