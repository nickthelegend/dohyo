/**
 * Every picture of the game: its place, its file, its own size. Nothing else in the app names a picture, so a new set
 * goes in here and in public/art, and nowhere else. The places are named after what they do, not after what is drawn.
 * docs/ART.md has the prompts. The page's head has three of its own in head.ts. Coin marks are real logos and live in public/coins.
 */
import { houseName } from "./lib/demo";

/** The names that come with the pictures. The bots' have to be the ones registered on the Season contract. */
export const CAST = { mascot: "Glaux", rival: "Talos", seats: ["Milon", "Atalanta"] } as const;

const FILES = {
  // The mascot, one picture per mood. All of them are stickers too.
  mascot: ["mascot.webp", 640, 640],
  win: ["mascot-win.webp", 640, 640],
  ko: ["mascot-ko.webp", 640, 640],
  cheer: ["glaux-cheer.webp", 640, 640],
  wave: ["glaux-wave.webp", 640, 640],
  think: ["glaux-think.webp", 640, 640],
  wait: ["glaux-wait.webp", 640, 640],
  search: ["glaux-search.webp", 640, 640],
  draw: ["glaux-draw.webp", 640, 640],
  lost: ["glaux-lost.webp", 640, 640],
  storm: ["glaux-storm.webp", 640, 640],
  refund: ["glaux-refund.webp", 640, 640],
  setup: ["glaux-setup.webp", 640, 640],
  rankUp: ["rank-up.webp", 512, 512],
  // The other corner, and the house bot.
  rival: ["mascot-b.webp", 640, 640],
  rivalWin: ["mascot-win-b.webp", 640, 640],
  rivalKo: ["mascot-ko-b.webp", 640, 640],
  bot: ["talos.webp", 900, 900],
  faceA: ["face-a.webp", 168, 168],
  faceB: ["face-b.webp", 168, 168],
  faceBot: ["talos-face.webp", 320, 320],
  // Scenes, edge to edge.
  arena: ["arena-night.webp", 1280, 853],
  clashScene: ["clash-scene.webp", 1280, 853],
  faceoff: ["arena-faceoff.webp", 1536, 1024],
  faceoffTall: ["arena-faceoff-tall.webp", 1080, 1500],
  bellStrike: ["bell-strike.webp", 1536, 1024],
  pot: ["season-pot.webp", 1536, 1024],
  vault: ["squad-vault.webp", 1536, 1024],
  ring: ["royale-ring.webp", 1536, 1024],
  tunnel: ["lost-tunnel.webp", 1536, 1024],
  stadium: ["stadium.webp", 1600, 1066],
  banner: ["banner.webp", 1400, 587],
  // Objects on a clear ground.
  clash: ["tile-clash.webp", 640, 640],
  royale: ["tile-royale.webp", 640, 640],
  squads: ["tile-squads.webp", 640, 640],
  trophy: ["trophy.webp", 640, 640],
  podium: ["podium.webp", 640, 640],
  bell: ["bell.webp", 640, 640],
  escrow: ["escrow-chest.webp", 640, 640],
  lots: ["amphora-lots.webp", 640, 640],
  scroll: ["scroll-quill.webp", 640, 640],
  radar: ["radar.webp", 640, 640],
  shield: ["reflector-shield.webp", 640, 640],
  seal: ["seal-ring.webp", 640, 640],
  light: ["oracle-lighthouse.webp", 640, 640],
  scale: ["stakes-scale.webp", 640, 640],
  sundial: ["sundial.webp", 640, 640],
  crest: ["crest.webp", 640, 640],
  // Nothing here yet.
  empty: ["empty.webp", 640, 640],
  emptyRing: ["empty-ring.webp", 640, 640],
  emptyWins: ["laurel-empty.webp", 640, 640],
  // Small ones.
  mark: ["mark.webp", 512, 512],
  tabHome: ["tab-home.webp", 160, 160],
  tabRooms: ["tab-rooms.webp", 160, 160],
  tabPlay: ["tab-play.webp", 160, 160],
  tabSquads: ["tab-squads.webp", 160, 160],
  tabYou: ["tab-you.webp", 160, 160],
  bronze: ["rank-bronze.webp", 512, 512],
  silver: ["rank-silver.webp", 512, 512],
  gold: ["rank-gold.webp", 512, 512],
  platinum: ["rank-platinum.webp", 512, 512],
  obsidian: ["rank-obsidian.webp", 512, 512],
  diamond: ["rank-diamond.webp", 512, 512],
} as const satisfies Record<string, readonly [file: string, w: number, h: number]>;

export type Slot = keyof typeof FILES;
export const ART = Object.fromEntries(Object.entries(FILES).map(([k, [file]]) => [k, `/art/${file}`])) as Record<Slot, string>;
/** The few pictures that say something the words beside them don't. */
const ALT: Partial<Record<Slot, string>> = { tunnel: "Glaux holding a lantern in a dark tunnel under the arena" };
/** For an <img>: the picture with its own size, so nothing jumps while it loads. */
export const pic = (s: Slot) => ({ src: ART[s], width: FILES[s][1], height: FILES[s][2], alt: ALT[s] ?? "" });

/* ---- people ---- */

/** Whoever stands in the ring: one drawing gives the body, its win, its knock-out and the round face. */
export interface Fighter {
  ready: string;
  win: string;
  ko: string;
  face: string;
}
const CORNERS: Record<"a" | "b", Fighter> = {
  a: { ready: ART.mascot, win: ART.win, ko: ART.ko, face: ART.faceA },
  b: { ready: ART.rival, win: ART.rivalWin, ko: ART.rivalKo, face: ART.faceB },
};
const BOT: Fighter = { ready: ART.bot, win: ART.bot, ko: ART.bot, face: ART.faceBot };
/** The house bot is himself in the ring; everybody else fights as the drawing of their corner. */
export const isBot = (who?: string | null) => houseName(who) === CAST.rival;
export const fighterOf = (who: string | null | undefined, corner: "a" | "b"): Fighter => (corner === "b" && isBot(who) ? BOT : CORNERS[corner]);

const AVATARS = Array.from({ length: 8 }, (_, i) => `/art/av-${i + 1}.webp`);
/** The house bots keep faces of their own, so no player is mistaken for one. */
const HOUSE_FACES: Record<string, string> = { [CAST.rival]: ART.faceBot, [CAST.seats[0]]: AVATARS[6], [CAST.seats[1]]: AVATARS[1] };
const FACES = AVATARS.filter((a) => !Object.values(HOUSE_FACES).includes(a));
/** Each face in three colours on three grounds, like player 2 in a fighting game (scripts/portrait-colours.py): 54 looks. */
const LOOKS = ["", "-gold", "-marble"].flatMap((c) => ["", "-sea", "-stone"].map((g) => `${c}${g}.webp`));
/** FNV-1a, mixed once more so the low digits spread evenly. */
const hash = (s: string) => {
  let h = [...s].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
/** The pictures a player can choose, by the id their profile keeps: a face, then a look. A new drawing keeps the id. */
const PICTURES = new Map<string, string>(FACES.flatMap((f, i) => LOOKS.map((l) => [`f${i + 1}${l.replace(".webp", "")}`, f.replace(".webp", l)] as const)));
export const PICTURE_FACES = FACES.map((_, i) => `f${i + 1}`);
export const PICTURE_LOOKS = LOOKS.map((l) => l.replace(".webp", ""));
/** The one that follows from an address, so nobody has to choose. */
export function pictureOf(address: string) {
  const h = hash(address);
  return `f${(h % FACES.length) + 1}${PICTURE_LOOKS[Math.floor(h / FACES.length) % LOOKS.length]}`;
}
/** A player's picture: their own choice, or the one their address gives them. A house bot's face is never anybody's choice. */
export function avatarOf(address?: string | null, chosen?: string) {
  const bot = houseName(address);
  if (bot && HOUSE_FACES[bot]) return HOUSE_FACES[bot];
  if (!address) return AVATARS[0];
  return PICTURES.get(chosen ?? "") ?? PICTURES.get(pictureOf(address))!;
}

/* ---- what players pick from ---- */

/** A squad's crest: id, picture, and the ground it stands on. The ids are saved with the squad. */
export const CRESTS: [id: string, slot: Slot, ground: string][] = [
  ["shields", "squads", "#0d3a43"],
  ["feather", "tabSquads", "#091c22"],
  ["bell", "bell", "#3a2f10"],
  ["chest", "escrow", "#12222a"],
  ["crown", "royale", "#36322a"],
  ["shield", "shield", "#0b2b33"],
  ["seal", "seal", "#2a2412"],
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
/** The stickers: name, picture, words to find it by. A sent one is saved as "pack/name", so names stay. */
export const STICKERS: { key: string; name: string; list: [name: string, slot: Slot, tags: string][] }[] = [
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
      ["Level up", "rankUp", "rank promotion shield up"],
    ],
  },
  {
    key: "ring",
    name: "The ring",
    list: [
      ["Talos", "bot", "bot house rival bring it"],
      ["Clash", "clash", "fists fight bump deal"],
      ["Final bell", "bell", "bell over ring"],
      ["Trophy", "trophy", "win cup gg"],
      ["Crown", "royale", "royale king crown best"],
      ["The vault", "escrow", "chest money vault bag"],
      ["Payday", "lots", "coins money pay"],
      ["Fair", "scale", "scale even balance fair"],
    ],
  },
];
/** The six that fly over a live fight. */
export const TAUNTS = ["come-on", "charge", "knocked-out", "we-won", "oh-no", "watching"].map((n) => `${STICKERS[0].key}/${n}`);

// The one picture that a style sheet needs.
document.documentElement.style.setProperty("--art-arena", `url(${ART.arena})`);
