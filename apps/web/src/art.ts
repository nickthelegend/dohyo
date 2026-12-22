/**
 * Every picture of the game: its place, its file, its own size. Nothing else in the app names a picture, so a new set
 * goes in here and in public/art, and nowhere else. The places are named after what they do, not after what is drawn.
 * docs/ART.md has the prompts. The page's head has three of its own in head.ts. Coin marks are real logos and live in public/coins.
 */
import { pairOf } from "./fighters";

/** Everybody who stands in the ring. */
export { asDrawn, faceOf, pairOf, type Wrestler } from "./fighters";
/** Every drawing faces right, so the house bot is turned round in the second corner like everybody else: no exceptions left. */
export const isBot = (_who?: string | null) => false;
/** One corner of the ring as Push.tsx asks for it, until the new bout brings both fighters with it. */
export function fighterOf(who: string | null | undefined, corner: "a" | "b") {
  const f = corner === "a" ? pairOf(who ?? "").a : pairOf("", who || "?").b!;
  return { ready: f.ready, win: f.win ?? f.ready, ko: f.sit ?? f.lost ?? f.ready, face: f.face };
}

/** The names that come with the pictures. The bots' are the ones the server registers on the Season contract. */
export const CAST = { mascot: "Kaji", rival: "Iwao", seats: ["Kashi", "Sugi"] } as const;

const FILES = {
  // The mascot, one picture per mood. All of them are stickers too.
  mascot: ["kaji-ready.webp", 480, 480],
  win: ["kaji-win.webp", 480, 480],
  ko: ["kaji-sit.webp", 480, 480],
  cheer: ["kaji-cheering.webp", 640, 640],
  wave: ["kaji-waving.webp", 480, 480],
  think: ["kaji-thinking.webp", 480, 480],
  wait: ["kaji-waiting.webp", 480, 480],
  search: ["kaji-searching.webp", 640, 640],
  draw: ["kaji-shrugging.webp", 480, 480],
  lost: ["kaji-sad.webp", 480, 480],
  thrown: ["kaji-lost.webp", 480, 480],
  asleep: ["kaji-asleep.webp", 480, 480],
  storm: ["kaji-storm.webp", 480, 480],
  refund: ["kaji-refund.webp", 640, 640],
  setup: ["kaji-setup.webp", 480, 480],
  rankUp: ["kaji-rankup.webp", 480, 480],
  bot: ["fighters/iwao-ready.webp", 687, 691],
  // Scenes, edge to edge.
  arena: ["ring-night.webp", 1536, 1024],
  arenaTall: ["ring-tall.webp", 1024, 1536],
  clashScene: ["nose-to-nose.webp", 1536, 1024],
  faceoff: ["push-wide.webp", 1536, 1024],
  faceoffTall: ["push-tall.webp", 1024, 1536],
  bellStrike: ["bell-strike.webp", 1536, 1024],
  pot: ["pot-night.webp", 1536, 1024],
  vault: ["squad-house.webp", 1536, 1024],
  ring: ["royale-ring.webp", 1536, 1024],
  tunnel: ["tunnel.webp", 1536, 1024],
  stadium: ["winner.webp", 1536, 1024],
  banner: ["banner-shelf.webp", 1536, 1024],
  training: ["training.webp", 1536, 1024],
  // Objects on a clear ground.
  clash: ["tile-clash.webp", 640, 640],
  royale: ["tile-royale.webp", 640, 640],
  squads: ["tile-squads.webp", 640, 640],
  trophy: ["trophy.webp", 640, 640],
  podium: ["podium.webp", 640, 640],
  bell: ["bell.webp", 640, 640],
  escrow: ["escrow-chest.webp", 640, 640],
  lots: ["amphora-lots.webp", 640, 640],
  payday: ["payday.webp", 640, 640],
  scroll: ["scroll-quill.webp", 640, 640],
  radar: ["radar.webp", 640, 640],
  shield: ["reflector-shield.webp", 640, 640],
  light: ["oracle-lighthouse.webp", 640, 640],
  scale: ["stakes-scale.webp", 640, 640],
  sundial: ["sundial.webp", 640, 640],
  crest: ["crest.webp", 640, 640],
  // Nothing here yet.
  empty: ["empty.webp", 640, 640],
  emptyRing: ["empty-ring.webp", 640, 640],
  emptyWins: ["laurel-empty.webp", 640, 640],
  // Small ones.
  mark: ["ring-mark.webp", 256, 256],
  tabHome: ["tab-home.webp", 160, 160],
  tabRooms: ["tab-rooms.webp", 160, 160],
  tabPlay: ["tab-play.webp", 160, 160],
  tabSquads: ["tab-squads.webp", 160, 160],
  tabYou: ["tab-face.webp", 160, 160],
  straw: ["rank-straw.webp", 512, 512],
  bronze: ["rank-bronze.webp", 512, 512],
  silver: ["rank-silver.webp", 512, 512],
  gold: ["rank-gold.webp", 512, 512],
  cyan: ["rank-cyan.webp", 512, 512],
  black: ["rank-black.webp", 512, 512],
} as const satisfies Record<string, readonly [file: string, w: number, h: number]>;

export type Slot = keyof typeof FILES;
export const ART = Object.fromEntries(Object.entries(FILES).map(([k, [file]]) => [k, `/art/${file}`])) as Record<Slot, string>;
/** The few pictures that say something the words beside them don't. */
const ALT: Partial<Record<Slot, string>> = { tunnel: "Kaji with a lantern in the dark tunnel to the ring" };
/** For an <img>: the picture with its own size, so nothing jumps while it loads. */
export const pic = (s: Slot) => ({ src: ART[s], width: FILES[s][1], height: FILES[s][2], alt: ALT[s] ?? "" });
/** For the three moods that stand 480 px wide on a desk: sharp there, and a phone keeps to the small file. */
export const large = (s: "search" | "refund" | "cheer") => ({ ...pic(s), srcSet: `${ART[s]} 640w, ${ART[s].replace(".webp", "-960.webp")} 960w`, sizes: "(max-width: 699px) 210px, 480px" });

/* ---- what players pick from ---- */

/** A squad's crest: id, picture, and the ground it stands on. The ids are saved with the squad. */
export const CRESTS: [id: string, slot: Slot, ground: string][] = [
  ["shields", "squads", "#0d3a43"],
  ["feather", "scroll", "#091c22"],
  ["bell", "bell", "#3a2f10"],
  ["chest", "escrow", "#12222a"],
  ["crown", "royale", "#36322a"],
  ["shield", "shield", "#0b2b33"],
  ["seal", "scale", "#2a2412"],
  ["light", "light", "#0d3a43"],
  ["cup", "trophy", "#12222a"],
  ["amphora", "lots", "#36322a"],
  ["sundial", "sundial", "#0b2b33"],
  ["temple", "crest", "#091c22"],
];
/** A squad's banner: id, picture, and the part of it that shows. */
export const BANNERS: [id: string, slot: Slot, at: string][] = [
  ["stadium", "stadium", "78% 30%"],
  ["vault", "vault", "78% 42%"],
  ["fists", "clashScene", "50% 45%"],
  ["night", "arena", "50% 60%"],
  ["bell", "bellStrike", "60% 45%"],
  ["ring", "ring", "60% 50%"],
  ["pot", "pot", "76% 45%"],
];
/** The stickers: name, picture, words to find it by. A sent one is saved as "pack/name", so a new name keeps the old id. */
export const STICKERS: { key: string; name: string; list: [name: string, slot: Slot, tags: string, id?: string][] }[] = [
  {
    key: "glaux",
    name: CAST.mascot,
    list: [
      ["Come on", "mascot", "fight ready fists box"],
      ["We won", "win", "win gg trophy yes happy"],
      ["Knocked out", "ko", "lost ko dizzy rekt stars"],
      ["Charge", "cheer", "go flag cheer war"],
      ["Hello", "wave", "gm hi wave bye"],
      ["Hmm", "think", "think hm wait what"],
      ["Tick tock", "wait", "wait slow time bored"],
      ["No idea", "draw", "shrug draw tie idk"],
      ["Oh no", "lost", "lost torn empty sad"],
      ["Watching", "search", "look eyes watch scope"],
      ["Storm", "storm", "rain bad down hide"],
      ["Level up", "rankUp", "rank promotion belt up"],
      ["Take it back", "refund", "refund money coins return"],
      ["Clean sweep", "setup", "sweep broom clean wipe"],
      ["Good night", "asleep", "sleep gn zzz tired bored"],
      ["Thrown out", "thrown", "fly fall lost out rekt"],
    ],
  },
  {
    key: "ring",
    name: "The ring",
    list: [
      [CAST.rival, "bot", "bot house rival bring it", "talos"],
      ["Deal", "clash", "fists fight bump grip", "clash"],
      ["Final bell", "bell", "bell over ring"],
      ["Trophy", "trophy", "win cup gg"],
      ["Crown", "royale", "royale king crown best"],
      ["The vault", "escrow", "chest money vault bag"],
      ["Payday", "payday", "coins money pay"],
      ["Draw lots", "lots", "lots luck draw chance"],
      ["Fair", "scale", "scale even balance fair"],
    ],
  },
];
/** The six that fly over a live fight. */
export const TAUNTS = ["come-on", "charge", "knocked-out", "we-won", "oh-no", "watching"].map((n) => `${STICKERS[0].key}/${n}`);

// The one picture that a style sheet needs.
document.documentElement.style.setProperty("--art-arena", `url(${ART.arena})`);
