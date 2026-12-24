/** Words as large as they go in a box. Pure: how wide something is comes from outside, so the tests can bring their own letters. */
export interface Room {
  w: number;
  h: number;
  /** The largest and the smallest letters, in px. Below the smallest a long name loses its middle instead. */
  most: number;
  least: number;
  /** What every line needs beside its letters, in em: an outline, or the room to stand askew. */
  edge?: number;
  askew?: number;
}
export interface Fitted {
  lines: string[];
  size: number;
  /** The widest line with all it needs, in px. */
  wide: number;
}

/** The words on n lines, with the widest line as short as it gets. */
function wrap(words: string[], n: number, em: (s: string) => number): string[] {
  if (n === 1) return [words.join(" ")];
  let best: string[] = [];
  let least = Infinity;
  for (let i = 1; i <= words.length - n + 1; i++) {
    const lines = [words.slice(0, i).join(" "), ...wrap(words.slice(i), n - 1, em)];
    const wide = Math.max(...lines.map(em));
    if (wide < least) [best, least] = [lines, wide];
  }
  return best;
}
/** One letter less, in the middle: "Thunderstruck" becomes "Thunde…struck", as an address is written. */
function shorter(word: string): string {
  const all = [...word];
  const gap = all.indexOf("…");
  const at = gap < 0 ? all.length >> 1 : gap;
  const [a, b] = [all.slice(0, at), all.slice(gap < 0 ? at : at + 1)];
  if (gap < 0) b.shift();
  (a.length > b.length ? a : b)[a.length > b.length ? "pop" : "shift"]();
  return `${a.join("")}…${b.join("")}`;
}

/** The same said shorter. The last word is what the name does, and stays whole: "wins!" */
function briefer(words: string[]): string[] | null {
  const [name, does] = [words.slice(0, -1), words.slice(-1)];
  const gap = name.indexOf("…");
  // A name of several words loses one of those in its middle.
  if (name.length > (gap < 0 ? 2 : 3)) {
    if (gap < 0) name[name.length >> 1] = "…";
    else name.splice(gap > name.length - 1 - gap ? gap - 1 : gap + 1, 1);
    return [...name, ...does];
  }
  const long = name.reduce((k, x, i) => ([...x].length > [...name[k]].length ? i : k), 0);
  if (!name.length || [...name[long]].length < 6) return null;
  name[long] = shorter(name[long]);
  return [...name, ...does];
}

export function fit(text: string, em: (s: string) => number, { w, h, most, least, edge = 0, askew = 0 }: Room): Fitted {
  let words = text.split(/\s+/).filter(Boolean);
  const enough = Math.min(least, most, h);
  for (;;) {
    let best: Fitted | null = null;
    for (let n = 1; n <= Math.min(3, words.length); n++) {
      const lines = wrap(words, n, em);
      const all = Math.max(...lines.map(em)) + edge + n * askew;
      const size = Math.min(most, h / n, w / all);
      // Another line has to be worth it, unless one line is too small to read.
      if (!best || size > best.size * (best.size < enough ? 1 : 1.5)) best = { lines, size, wide: size * all };
    }
    if (best!.size >= enough) return best!;
    const less = briefer(words);
    if (!less) return best!;
    words = less;
  }
}

/** An address as short() writes it, in its two halves: "GCHF" and "…H3HE". Null for a name. */
export function halves(name: string): [string, string] | null {
  const at = /^[GC][A-Z2-7]{3}…[A-Z2-7]{4}$/.test(name) ? name.indexOf("…") : -1;
  return at < 0 ? null : [name.slice(0, at), name.slice(at)];
}

/** A long name in a small line. */
export const brief = (name: string) => (name.length > 12 ? `${[...name].slice(0, 11).join("").trimEnd()}…` : name);

/** A name in a picture this wide. On a phone an address is only its last letters, everywhere: one form on one screen. */
export const nameIn = (name: string, wide: number) => (wide < 480 && halves(name)?.[1]) || name;

let pen: CanvasRenderingContext2D | null = null;
/** How wide words are in the big letters, in em, with the letters this much closer together. */
export function emOf(weight: number, spacing: number): (s: string) => number {
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.font = `${weight} 100px ${getComputedStyle(document.documentElement).getPropertyValue("--display")}`;
  const p = pen;
  return (s) => p.measureText(s).width / 100 + spacing * [...s].length;
}
