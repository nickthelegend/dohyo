/**
 * What a chat shows for a link: a title, a line and a picture of its own for each fight, squad and room. A chat doesn't run
 * the page's script, so the tags have to be in the answer. `deploy/vercel.json` sends the chats' readers here; when this
 * process serves the page too, the tags go into its index.html.
 */
import { PRODUCT, exactXlm, scorePct } from "@dohyo/sdk";
import { minutes, outcomeOf, planFight, planRoom, planSquad, pot, short, utcDay, type Plan, type Who } from "./pictures.ts";
import type { ClashFact, RoomFact, SquadFact } from "./social/facts.ts";

/** Where the server gets it from: its own lists. Only a fight or a squad newer than those is looked up on chain. */
export interface Known {
  clash(id: string): Promise<ClashFact | null>;
  squad(id: string): Promise<SquadFact | null>;
  room(id: string): RoomFact | null;
  /** The crest its captain chose, or "". */
  crest(squad: string): string;
  who(address: string): Promise<Who>;
}
export type Kind = "clash" | "squads" | "rooms";
export interface Shared {
  /** Its address in the app. */
  path: string;
  title: string;
  words: string;
  plan: Plan;
  /** Nothing about it will change, short of somebody's name. */
  final: boolean;
}

const PAGE = /^\/(clash|squads|rooms)\/(\d{1,12})(?:\/[\w-]*)?$/;
/** The fight, squad or room behind an address of the app. */
export function linkOf(path: string): [Kind, string] | null {
  const m = PAGE.exec(path);
  return m && [m[1] as Kind, String(Number(m[2]))];
}

const called = (w: Who) => `${w.name || short(w.address)}${w.bot ? " (bot)" : ""}`;
const pct = (score: string) => scorePct(BigInt(score)).replace("-", "−");
const side = (s: { symbol: string; up: boolean }) => `${s.symbol} ${s.up ? "up" : "down"}`;

/** Nobody but our own scripts and bots was in it. */
const ours = (all: (Who | null)[]) => all.some((w) => w?.scripted) && all.every((w) => !w || w.bot || w.scripted);
const TESTS = " Played by our own test accounts.";

function fight(c: ClashFact, a: Who, b: Who | null): Pick<Shared, "title" | "words"> {
  const [one, two] = [called(a), b && called(b)];
  const scores = `${side(c.a)} ${pct(c.a.score)}, ${side(c.b)} ${pct(c.b.score)}.`;
  switch (outcomeOf(c)) {
    case "won": {
      const first = c.winner === c.creator;
      return { title: `${first ? one : two} beat ${first ? two : one}`, words: `${scores} ${pot(c)} paid out by a Stellar contract. Watch it again in 20 seconds.` };
    }
    case "even":
      return { title: `${one} and ${two} drew`, words: `${scores} Both stakes went back.` };
    case "void":
      return { title: `${one} against ${two}: no result`, words: "A price was missing, so both stakes went back." };
    case "on":
      return { title: `${one} against ${two}`, words: `${side(c.a)} against ${side(c.b)}, from ${utcDay(c.startTs)}, for ${pot(c)}.` };
    case "off":
      return { title: `Fight #${c.id} was called off`, words: "The stake went back." };
    default:
      return { title: `${one} wants a fight`, words: `${side(c.a)} against ${c.bOpen ? "a coin of your choice" : side(c.b)}. ${exactXlm(c.stake)} test XLM each, from ${utcDay(c.startTs)}.` };
  }
}

export async function shared(k: Known, kind: Kind, id: string): Promise<Shared | null> {
  const path = `/${kind}/${id}`;
  if (kind === "clash") {
    const c = await k.clash(id);
    if (!c) return null;
    const [a, b] = await Promise.all([k.who(c.creator), c.joiner ? k.who(c.joiner) : null]);
    const said = fight(c, a, b);
    return { path, title: said.title, words: said.words + (ours([a, b]) ? TESTS : ""), plan: planFight(c, a, b), final: ["Settled", "Refunded", "Cancelled"].includes(c.status) };
  }
  if (kind === "squads") {
    const s = await k.squad(id);
    if (!s) return null;
    const members = await Promise.all(s.members.slice(0, 5).map((m) => k.who(m.address)));
    const n = s.members.length;
    return { path, title: `${s.name}, a squad on ${PRODUCT}`, words: `${s.secondKey ? "The founder holds a second key." : `Squad of ${n}.`} ${s.vault ? "One pot on Stellar, moved only by its votes." : "They talk, vote and fight together."}${(await k.who(s.founder)).scripted ? " Made by our own test accounts." : ""}`, plan: planSquad(s, k.crest(id), members), final: false };
  }
  const r = k.room(id);
  return r && { path, title: `${r.symbol} up or down?`, words: `A new round every ${minutes(r)} minutes. Winners split the pool, in test XLM.`, plan: planRoom(r), final: false };
}

/* ---- as HTML ---- */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** What a link says that has nothing of its own: the same as index.html. */
export const GENERAL = { path: "/", title: `${PRODUCT}: sumo on live prices`, words: "Your coin pushes. Theirs pushes back. Whoever is ahead at the bell wins the pot, paid by a Stellar contract.", picture: "/art/share-card.jpg" };
export interface Tags {
  path: string;
  title: string;
  words: string;
  /** Its address on the page's site. */
  picture: string;
}
export function tags(t: Tags, page: string): string {
  const meta = (key: "property" | "name", k: string, v: string) => `<meta ${key}="${k}" content="${esc(v)}" />`;
  return [
    `<title>${esc(t.title)}</title>`,
    meta("name", "description", t.words),
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", PRODUCT),
    meta("property", "og:title", t.title),
    meta("property", "og:description", t.words),
    meta("property", "og:url", page + t.path),
    meta("property", "og:image", page + t.picture),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta("property", "og:image:alt", t.title),
    meta("name", "twitter:card", "summary_large_image"),
  ].join("\n    ");
}
/** For a chat's reader, which never opens the app. */
export const smallPage = (t: Tags, page: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    ${tags(t, page)}
  </head>
  <body><a href="${esc(page + t.path)}">${esc(t.title)}</a></body>
</html>
`;
/** The app's own page with this link's tags instead of the general ones. */
export const withTags = (index: string, t: Tags, page: string) =>
  index.replace(/\s*<title>[^<]*<\/title>/, "").replace(/\s*<meta (?:name="(?:description|twitter:[\w:]+)"|property="og:[\w:]+")[^>]*>/g, "").replace(/\s*<\/head>/, () => `\n    ${tags(t, page)}\n  </head>`);
