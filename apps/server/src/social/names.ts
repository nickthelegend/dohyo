/**
 * Names that pretend to be somebody else. "Таlos" with two Cyrillic letters, "Ta1os" and "T A L O S" all read as Talos,
 * so names are compared by what they look like. One name keeps to one alphabet.
 */
import { PRODUCT } from "@dohyo/sdk";
import type { Context } from "./context.ts";

/** The writing systems of living languages (Unicode's recommended list). Others are mostly good for imitating letters. */
const SCRIPTS = [
  "Latin", "Greek", "Cyrillic", "Armenian", "Georgian", "Hebrew", "Arabic", "Thaana", "Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala",
  "Thai", "Lao", "Tibetan", "Myanmar", "Ethiopic", "Khmer", "Han", "Hiragana", "Katakana", "Hangul", "Bopomofo",
].map((name) => ({ name, re: new RegExp(`\\p{Script=${name}}`, "u") }));
/** Written together every day, and nobody takes one for the other. */
const TOGETHER = [["Latin", "Han", "Hiragana", "Katakana"], ["Latin", "Han", "Bopomofo"], ["Latin", "Han", "Hangul"]];
/** Latin letters of phonetic alphabets and small capitals: ɑ, ʟ, ᴏ. */
const PHONETIC = /[\u0250-\u02ff\u1d00-\u1dbf\u2c60-\u2c7f\ua720-\ua7ff\uab30-\uab6f]/u;

/** Whether a name keeps to one alphabet, or to a mix that is everyday writing. */
export function oneAlphabet(name: string): boolean {
  const used = new Set<string>();
  for (const ch of name.normalize("NFKC")) {
    if (!/\p{L}/u.test(ch) || ch === "ー") continue;
    const script = SCRIPTS.find((s) => s.re.test(ch));
    if (!script || PHONETIC.test(ch)) return false;
    used.add(script.name);
  }
  return used.size < 2 || TOGETHER.some((t) => [...used].every((s) => t.includes(s)));
}

/** Letters and digits by the Latin letter they look like, as they are typed. */
const LOOKS = new Map<string, string>();
for (const [to, from] of Object.entries({
  a: "аАαΑäÄ4", b: "вВβΒЬь8", c: "сСϲϹ", d: "ԁđĐ", e: "еЕεΕёЁєЄ3", g: "ɡ9", h: "нНһҺΗհħĦ", j: "јЈϳ", k: "кКκΚ", l: "iIіІιΙıłŁӏӀ1|", m: "мМΜ", n: "пПηΝո", o: "оОοΟσօøØ0", p: "рРρΡ", q: "ԛ", r: "гГ",
  s: "ѕЅ5", t: "тТτΤŧŦ7", u: "υս", v: "νѵѴ", w: "ωԝԜшШ", x: "хХχΧ", y: "уУγΥүҮ", z: "ΖzZ2",
}))
  for (const ch of from) LOOKS.set(ch, to);

const bare = (word: string) =>
  [...word.normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "")].map((ch) => LOOKS.get(ch) ?? ch.toLowerCase()).join("").replace(/rn/g, "m").replace(/vv/g, "w").replace(/[ ._'-]+/g, "");
const seen = new Map<string, string>();
/** What a name looks like, without accents, spaces and dots. An i, an l and a 1 are the same here. */
export function looks(name: string): string {
  let l = seen.get(name);
  if (l === undefined) {
    if (seen.size > 5_000) seen.clear();
    seen.set(name, (l = bare(name)));
  }
  return l;
}
const alike = (a: string, b: string) => !!looks(a) && looks(a) === looks(b);

/** Names that would look like the app speaking. */
const RESERVED = ["bot", "house bot", "coach", "claude", "captain", "house", "admin", "moderator", "mod", "support", "system", "server", "official", "everyone", "here", PRODUCT, `${PRODUCT} team`, `${PRODUCT} bot`, `${PRODUCT} support`];

/** What the house bots were called until Dec 22. The first Season contract still says so, so nobody else takes these. */
const BOTS_BEFORE = ["Talos", "Milon", "Atalanta"];

/** The house's bot this name imitates, or what else it can't be, in words. Null if it is nobody's. */
export function imitates(x: Context, name: string): string | null {
  const words = [name, ...name.split(/[\s._-]+/)];
  for (const bot of x.house().values()) if (words.some((w) => alike(w, bot))) return `That name looks like ${bot}, one of the house bots. Pick another one.`;
  for (const bot of BOTS_BEFORE) if (words.some((w) => alike(w, bot))) return `That name looks like ${bot}, a house bot's name from before. Pick another one.`;
  return RESERVED.some((r) => alike(name, r)) ? "That name looks like the app itself. Pick another one." : null;
}
/** The same for a squad's captain, whoever else that is. */
export function captainLike(x: Context, name: string, viewer: string): string | null {
  for (const s of x.facts.squads.values()) {
    if (s.founder === viewer) continue;
    // The name they signed for, here or with their seat. Names from before sign-in give way.
    const theirs = x.db.get<{ name: string }>("SELECT name FROM people WHERE address = ? AND EXISTS (SELECT 1 FROM keys WHERE account = people.address)", s.founder)?.name || s.members.find((m) => m.address === s.founder)?.name;
    if (theirs && alike(name, theirs)) return `That name looks like ${theirs}, the captain of ${s.name}. Pick another one.`;
  }
  return null;
}
