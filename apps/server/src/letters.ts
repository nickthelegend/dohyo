/** Words as outlines (scripts/picture-art.py), so a picture needs no font on the machine that draws it. */
import { readFileSync } from "node:fs";

interface Letters {
  /** How far each letter moves on, and its outline, in thousandths of the type size. */
  glyphs: Record<string, [number, string]>;
  kern: Record<string, Record<string, number>>;
}
let read: Letters | undefined;
const letters = () => (read ??= JSON.parse(readFileSync(new URL("../art/letters.json", import.meta.url), "utf8")) as Letters);

/** Whether every letter of it is there. Latin, Greek and Cyrillic are; the others need more than one outline per letter. */
export const canWrite = (s: string) => [...s.normalize("NFC")].every((c) => Object.hasOwn(letters().glyphs, c));

export interface Style {
  size: number;
  fill: string;
  /** Where `x` is: the first letter's left edge, the middle, or the last one's right edge. */
  at?: "start" | "middle" | "end";
  /** The most it may take up. A longer one gets smaller. */
  most?: number;
}
export interface Written {
  svg: string;
  width: number;
  /** Where it starts, and the size it came out at. */
  x: number;
  size: number;
}
/** A little closer together than the font has it, as the app's headlines are. */
const TIGHT = -18;

export function write(text: string, x: number, y: number, { size, fill, at = "start", most = Infinity }: Style): Written {
  const { glyphs, kern } = letters();
  const all = [...text.normalize("NFC")];
  let wide = 0;
  const parts = all.map((c, i) => {
    const [step, d] = glyphs[c];
    const part = d ? `<path transform="translate(${wide})" d="${d}"/>` : "";
    wide += step + (i < all.length - 1 ? TIGHT + (kern[c]?.[all[i + 1]] ?? 0) : 0);
    return part;
  });
  const fits = Math.min(size, (most / wide) * 1000);
  const width = (wide * fits) / 1000;
  const from = at === "start" ? x : at === "middle" ? x - width / 2 : x - width;
  return { svg: `<g fill="${fill}" transform="translate(${from.toFixed(1)} ${y}) scale(${(fits / 1000).toFixed(4)})">${parts.join("")}</g>`, width, x: from, size: fits };
}
