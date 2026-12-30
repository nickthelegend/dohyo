/**
 * The picture a chat shows for a shared link: a fight, a squad or a room, as JPG, because chats don't show SVG. Drawn from
 * what the server knows of the chain, in the ring of the app, with the app's own wrestlers.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { OverlayOptions } from "sharp";
import { beltsOf, castOf, exactXlm, scorePct, type Belt, type Cast } from "@dohyo/sdk";
import { canWrite, write } from "./letters.ts";
import { refuse } from "./social/errors.ts";
import type { ClashFact, RoomFact, SideFact, SquadFact } from "./social/facts.ts";

export const WIDE = 1200;
export const HIGH = 630;
/** Goes up when they are drawn another way, so nobody gets an old one from the disk. */
const DRAWING = 1;
const ART = fileURLToPath(new URL("../art/", import.meta.url));
const COINS = `${ART}coins/`;

/** Somebody in a picture: the name others see, and who they stand in the ring as. */
export interface Who {
  address: string;
  name: string;
  picture?: string;
  /** A house bot's name. */
  bot?: string;
  /** One of our own scripts plays it. */
  scripted?: "Demo" | "Test";
}
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
/** As the picture can write it. A name in an alphabet it has no letters for is in the link's title. */
const written = (w: Who) => (w.name && canWrite(w.name) ? w.name : short(w.address));
const tagOf = (w: Who) => (w.bot ? "Bot" : w.scripted);
export const castFor = (w: Who): Cast => castOf(w.address, w.picture, w.bot);

const INK = "#eef9fa";
const MUTED = "#9db0b5";
const GOLD = "#e6c65c";
const [CYAN, CREAM] = ["#19e6f5", "#e4dcc6"];
const [GREEN, RED] = ["#30d158", "#ff453a"];
const LINE: Record<Belt, string> = { "": CYAN, "-gold": GOLD, "-white": CREAM };

/* ---- what goes into a picture ---- */

interface Figure {
  file: string;
  /** Where the feet are. */
  x: number;
  y: number;
  /** Looks to the left. */
  left?: boolean;
  /** Not taller than this, so it stays under the words. */
  tall: number;
  /** In the air, turned by so many degrees. */
  turn?: number;
  /** The colour of the ring under the feet. */
  ring?: string;
  /** Nobody stands there yet: only the outline of somebody. */
  shade?: boolean;
}
/** Where the feet are, and how much room there is over them under the words. */
const [FLOOR, STANDS] = [500, 296];
export interface Plan {
  figures: Figure[];
  /** Pictures on top: a crest or a coin. */
  marks: { file: string; x: number; y: number; size: number }[];
  svg: string;
}

const arrow = (x: number, y: number, up: boolean) => `<path fill="${up ? GREEN : RED}" d="${up ? `M${x} ${y}h24l-12-21z` : `M${x} ${y - 21}h24l-12 21z`}"/>`;
/** One corner's words: the name, what they called and how it went. */
function corner(right: boolean, name: string, tag: string | undefined, side: { symbol: string; up: boolean } | null, score: string | null, color: string): string {
  const x = right ? WIDE - 52 : 52;
  const at = right ? "end" : "start";
  const n = write(name, x, 82, { size: 40, fill: INK, at, most: tag ? 206 : 300 });
  let out = n.svg;
  if (tag) {
    const wide = write(tag, 0, 0, { size: 24, fill: MUTED }).width + 24;
    const from = right ? n.x - 14 - wide : n.x + n.width + 14;
    out += `<rect x="${from}" y="52" width="${wide}" height="36" rx="11" fill="#12222a"/>${write(tag, from + 12, 78, { size: 24, fill: MUTED }).svg}`;
  }
  if (side) {
    const word = side.up ? "up" : "down";
    const up = write(word, right ? x : 0, 126, { size: 30, fill: side.up ? GREEN : RED, at });
    const coin = write(side.symbol, 0, 126, { size: 30, fill: INK });
    const from = right ? x - up.width - 34 - 12 - coin.width : x;
    out += write(side.symbol, from, 126, { size: 30, fill: INK }).svg + arrow(from + coin.width + 12, 125, side.up) + write(word, from + coin.width + 12 + 34, 126, { size: 30, fill: side.up ? GREEN : RED }).svg;
  }
  if (score !== null) out += write(score, x, 192, { size: 56, fill: color, at }).svg;
  return out;
}
const head = (title: string, under: string, fill = INK) => write(title, WIDE / 2, 98, { size: 72, fill, at: "middle", most: 470 }).svg + (under ? write(under, WIDE / 2, 148, { size: 32, fill: GOLD, at: "middle", most: 460 }).svg : "");
const pct = (s: SideFact) => scorePct(BigInt(s.score)).replace("-", "−");
/** "Dec 24, 20:10 UTC" */
export const utcDay = (t: number) => `${new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })} UTC`;
export const pot = (c: ClashFact) => `${exactXlm(BigInt(c.stake) * 2n)} test XLM`;

/** The words of the middle, for the title of the link too. */
export type Outcome = "won" | "even" | "void" | "on" | "open" | "off";
export const outcomeOf = (c: ClashFact): Outcome => (c.status === "Settled" ? "won" : c.status === "Refunded" ? (c.stale ? "void" : "even") : c.status === "Matched" ? "on" : c.status === "Cancelled" ? "off" : "open");

export function planFight(c: ClashFact, a: Who, b: Who | null): Plan {
  const is = outcomeOf(c);
  const [one, two] = [castFor(a), b && castFor(b)];
  const [mine, theirs] = beltsOf(one, two);
  const [nameA, nameB] = [written(a), b && written(b)];
  const scored = is === "won" || is === "even";
  const words =
    corner(false, nameA, tagOf(a), c.a, scored ? pct(c.a) : null, CYAN) +
    corner(true, nameB ?? "Your corner", b ? tagOf(b) : undefined, c.bOpen && !b ? null : c.b, scored ? pct(c.b) : null, CREAM);
  const under = (x: number, belt: Belt) => ({ x, ring: LINE[belt] });
  if (is === "won") {
    const first = c.winner === c.creator;
    const figures: Figure[] = [
      { file: `${first ? one.drawing : two!.drawing}-push${first ? mine : theirs}`, y: FLOOR, tall: STANDS, ...under(first ? 400 : WIDE - 400, first ? mine : theirs), left: !first },
      { file: `${first ? two!.drawing : one.drawing}-lost${first ? theirs : mine}`, x: first ? 830 : WIDE - 830, y: FLOOR - 8, tall: STANDS - 6, left: first, turn: first ? 14 : -14 },
    ];
    return { figures, marks: [], svg: words + head(`${first ? nameA : nameB} wins`, `${pot(c)} paid out`, GOLD) };
  }
  const pose = is === "on" ? "push" : "ready";
  const figures: Figure[] = [{ file: `${one.drawing}-${pose}${mine}`, y: FLOOR, tall: STANDS, ...under(400, mine) }];
  if (two) figures.push({ file: `${two.drawing}-${pose}${theirs}`, y: FLOOR, tall: STANDS, ...under(WIDE - 400, theirs), left: true });
  else if (is === "open") figures.push({ file: "goro-ready", x: WIDE - 400, y: FLOOR, tall: STANDS, left: true, shade: true, ring: "#5d747b" });
  const [title, line] = {
    even: ["A draw", "Both stakes went back"],
    void: ["No result", "Both stakes went back"],
    on: [utcDay(c.startTs), `${pot(c)} to win`],
    open: ["Who fights?", `${pot(c)} to win`],
    off: ["Called off", "The stake went back"],
  }[is];
  return { figures, marks: [], svg: words + head(title, line) };
}

/** A crest or a coin, the name beside it, and a line under both. */
function banner(mark: string | null, name: string, line: string): Pick<Plan, "marks" | "svg"> {
  const size = 112;
  const room = mark ? size + 26 : 0;
  const n = write(name, 0, 0, { size: 84, fill: INK, most: 1_060 - room });
  const x = (WIDE - room - n.width) / 2;
  return { marks: mark ? [{ file: mark, x: Math.round(x), y: 40, size }] : [], svg: write(name, x + room, 96 + n.size * 0.35, { size: n.size, fill: INK }).svg + write(line, WIDE / 2, 204, { size: 34, fill: GOLD, at: "middle" }).svg };
}
/** The app's crests in its order, for a squad whose captain chose none (chat/crest.tsx). */
export const CRESTS = ["shields", "feather", "bell", "chest", "crown", "shield", "seal", "light", "cup", "amphora", "sundial", "temple"];
export const crestOf = (id: string, chosen: string) => (CRESTS.includes(chosen) ? chosen : CRESTS[(Number(id) * 5 + Math.floor(Number(id) / CRESTS.length)) % CRESTS.length]);

export function planSquad(s: SquadFact, crest: string, members: Who[]): Plan {
  const seen = members.filter((m) => m.address !== s.secondKey).slice(0, 5);
  const step = Math.min(250, 860 / Math.max(1, seen.length - 1));
  const figures = seen.map((m, i): Figure => {
    const cast = castFor(m);
    const x = Math.round(WIDE / 2 + (i - (seen.length - 1) / 2) * step);
    return { file: `${cast.drawing}-ready${cast.wish ?? ""}`, x, y: FLOOR - (i % 2) * 16, tall: STANDS - 22 - (i % 2) * 16, left: x > WIDE / 2, ring: LINE[cast.wish ?? ""] };
  });
  // Those further back first.
  figures.sort((p, q) => p.y - q.y);
  return { figures, ...banner(`crest-${crestOf(s.id, crest)}`, canWrite(s.name) ? s.name : `Squad ${s.id}`, s.secondKey ? "Founder’s second key" : `Squad of ${s.members.length}`) };
}

const COIN: Record<string, string> = { MATIC: "pol", XAU: "gold", EUR: "eurusd", GBP: "gbpusd" };
export const minutes = (r: RoomFact) => Math.round(r.period / 60);
export function planRoom(r: RoomFact): Plan {
  const name = COIN[r.symbol] ?? r.symbol.toLowerCase();
  const file = ["svg", "png", "webp"].map((x) => `${COINS}${name}.${x}`).find((f) => existsSync(f));
  return {
    figures: [
      { file: "hana-ready", x: 400, y: FLOOR, tall: STANDS - 22, ring: GREEN },
      { file: "goro-ready-white", x: WIDE - 400, y: FLOOR, tall: STANDS - 22, left: true, ring: RED },
    ],
    ...banner(file ?? null, `${r.symbol} up or down?`, `Every ${minutes(r)} minutes`),
  };
}

/* ---- drawing ---- */

/** libvips, loaded with the first picture: a server nobody asks for one doesn't carry it. One thread and nothing kept, for a small machine. */
let engine: Promise<typeof import("sharp")> | undefined;
const sharp = async () =>
  (engine ??= import("sharp").then((m) => {
    m.default.concurrency(1);
    m.default.cache(false);
    return m;
  })).then((m) => m.default);

export async function draw(p: Plan): Promise<Buffer> {
  const vips = await sharp();
  const svg = (inner: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${HIGH}">${inner}</svg>`);
  const rings = p.figures.filter((f) => f.ring).map((f) => `<ellipse cx="${f.x}" cy="${f.y - 6}" rx="100" ry="20" fill="${f.ring}" fill-opacity=".16" stroke="${f.ring}" stroke-width="5"/>`);
  const layers: OverlayOptions[] = [{ input: svg(rings.join("")), left: 0, top: 0 }];
  for (const f of p.figures) {
    let img = vips(`${ART}${f.file}.webp`);
    if (f.left) img = img.flop();
    if (f.turn) img = vips(await img.toBuffer()).rotate(f.turn, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    if (f.shade) img = img.ensureAlpha().linear([0, 0, 0, 1], [13, 44, 52, 0]);
    // Turned and cut to its edges first, because it is the turned one that has to fit.
    if (f.turn || f.shade) img = vips(await img.png({ compressionLevel: 1 }).toBuffer());
    if (f.turn) img = vips(await img.trim({ threshold: 1 }).png({ compressionLevel: 1 }).toBuffer());
    img = img.resize({ height: f.tall, withoutEnlargement: true });
    const { data, info } = await img.png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
    layers.push({ input: data, left: Math.round(f.x - info.width / 2), top: Math.round(f.y - info.height) });
  }
  for (const m of p.marks) {
    // A coin's logo is made for a white disc (components/ui.tsx), and Stellar's leaves room around it.
    const coin = m.file.includes("/");
    const size = m.file.endsWith("/xlm.svg") ? Math.round(m.size * 0.7) : m.size;
    if (coin) layers.push({ input: svg(`<circle cx="${m.x + m.size / 2}" cy="${m.y + m.size / 2}" r="${m.size / 2}" fill="#fff"/>`), left: 0, top: 0 });
    const round = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);
    const img = vips(coin ? m.file : `${ART}${m.file}.webp`, { density: 300 }).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } });
    const input = await (coin && size === m.size ? img.composite([{ input: round, blend: "dest-in" }]) : img).png({ compressionLevel: 1 }).toBuffer();
    layers.push({ input, left: Math.round(m.x + (m.size - size) / 2), top: Math.round(m.y + (m.size - size) / 2) });
  }
  layers.push({ input: svg(p.svg), left: 0, top: 0 });
  return vips(`${ART}ring.jpg`).composite(layers).jpeg({ quality: 86, chromaSubsampling: "4:4:4" }).toBuffer();
}

/* ---- keeping ---- */

export interface Asked {
  /** "clash-1145" */
  id: string;
  plan: Plan;
  /** Nothing in it will change, short of a new name. */
  final: boolean;
}
/** The same picture always has the same mark, and a new name or result another one. */
export const markOf = (p: Plan) => createHash("sha256").update(`${DRAWING}${JSON.stringify(p)}`).digest("hex").slice(0, 12);

/** Draws one at a time, whoever asks. Finished ones are kept on the disk, up to a limit, the others for a minute. */
export class Pictures {
  private readonly now = new Map<string, Promise<Buffer>>();
  private readonly recent = new Map<string, { at: number; jpg: Buffer }>();
  private last: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly dir: string,
    private readonly mostBytes = 40_000_000,
    private readonly render: (p: Plan) => Promise<Buffer> = draw,
    private readonly line = 20,
  ) {}

  /** `pay` is called only if it has to be drawn. It may refuse. */
  async get(a: Asked, pay: () => void = () => {}): Promise<Buffer> {
    const key = `${a.id}-${markOf(a.plan)}`;
    const file = join(this.dir, `${key}.jpg`);
    if (a.final && existsSync(file)) return readFileSync(file);
    const had = this.recent.get(key);
    if (had && Date.now() - had.at < 60_000) return had.jpg;
    const soon = this.now.get(key);
    if (soon) return soon;
    pay();
    if (this.now.size >= this.line) refuse("SLOW_DOWN", "Too many pictures at once. Try again in a few seconds.", { retryAfter: 5 });
    const made = this.last.then(() => this.render(a.plan));
    this.last = made.catch(() => {});
    this.now.set(key, made);
    try {
      const jpg = await made;
      if (a.final) this.save(file, jpg);
      else this.remember(key, jpg);
      return jpg;
    } finally {
      this.now.delete(key);
    }
  }
  private remember(key: string, jpg: Buffer) {
    this.recent.set(key, { at: Date.now(), jpg });
    for (const [k, v] of this.recent) if (this.recent.size > 12 || Date.now() - v.at > 60_000) this.recent.delete(k);
  }
  /** Beside its place first, so nobody reads half a picture. The oldest go when there are too many. */
  private save(file: string, jpg: Buffer) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(`${file}.new`, jpg);
    renameSync(`${file}.new`, file);
    const all = readdirSync(this.dir).map((f) => ({ f: join(this.dir, f), ...pick(statSync(join(this.dir, f))) }));
    let size = all.reduce((s, x) => s + x.size, 0);
    for (const x of all.sort((p, q) => p.at - q.at)) {
      if (size <= this.mostBytes) break;
      if (x.f === file) continue;
      rmSync(x.f, { force: true });
      size -= x.size;
    }
  }
}
const pick = (s: { size: number; mtimeMs: number }) => ({ size: s.size, at: s.mtimeMs });
