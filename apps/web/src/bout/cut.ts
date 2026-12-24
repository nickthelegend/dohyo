/**
 * One picture of a fighter, with the few measures the ring needs. They are read from the picture itself, so a new drawing
 * stands on its feet and reaches the other's hands without a number being typed in anywhere.
 */
import type { Pose, Wrestler } from "../fighters";

export interface Cut {
  img: HTMLImageElement;
  w: number;
  h: number;
  /** Pixels from the left edge to the middle between the feet: the picture stands on this point. */
  foot: number;
  /** From there to the hindmost and to the foremost foot. */
  back: number;
  front: number;
  /** From there to the foremost hand, and how high above the ground that hand is. */
  reach: number;
  hand: number;
  /** Drawn in the middle of a jump: only the tip of a toe is down there, so nobody can stand like this. */
  air: boolean;
}
export type Look = Partial<Record<Pose, Cut>> & { ready: Cut };

const FINE = 220;
function measure(img: HTMLImageElement): Cut {
  const { naturalWidth: w, naturalHeight: h } = img;
  const k = FINE / h;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k));
  c.height = FINE;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, c.width, FINE);
  const px = g.getImageData(0, 0, c.width, FINE).data;
  const solid = (x: number, y: number) => px[(y * c.width + x) * 4 + 3] > 120;
  let [left, right] = [c.width, 0];
  for (let y = Math.floor(FINE * 0.93); y < FINE; y++) for (let x = 0; x < c.width; x++) if (solid(x, y)) (left = Math.min(left, x)), (right = Math.max(right, x + 1));
  // The hands: whatever is furthest to the right above the knees.
  let tip = 0;
  for (let y = 0; y < FINE * 0.7; y++) for (let x = c.width - 1; x > tip; x--) if (solid(x, y)) tip = x;
  let [sum, n] = [0, 0];
  for (let y = 0; y < FINE * 0.7; y++) for (let x = Math.max(0, tip - 5); x <= tip; x++) if (solid(x, y)) (sum += FINE - y), n++;
  const air = right - left < FINE * 0.08;
  if (air) [left, right] = [c.width * 0.3, c.width * 0.7];
  const foot = (left + right) / 2;
  return { air, img, w, h, foot: foot / k, back: (foot - left) / k, front: (right - foot) / k, reach: (tip + 1 - foot) / k, hand: n ? sum / n / k : h / 2 };
}

const kept = new Map<string, Promise<HTMLImageElement>>();
export function picture(src: string): Promise<HTMLImageElement> {
  let p = kept.get(src);
  if (!p) {
    p = new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => (kept.delete(src), no(new Error(`${src} didn't load`)));
      i.src = src;
    });
    kept.set(src, p);
  }
  return p;
}
const cuts = new Map<string, Cut>();
async function cutOf(src: string): Promise<Cut> {
  const img = await picture(src);
  let c = cuts.get(src);
  if (!c) cuts.set(src, (c = measure(img)));
  return c;
}
const pick = async (w: Wrestler, poses: Pose[]) => Object.fromEntries((await Promise.all(poses.map(async (p) => (w[p] ? ([p, await cutOf(w[p]!)] as const) : null)))).filter((x) => x !== null));
export const RING = "/art/ring-night.webp";
/** The two poses a bout begins with. */
export const firstLook = (w: Wrestler) => pick(w, ["ready", "push"]) as Promise<Look>;
/** Loads the ring and who will stand in it while somebody still picks, so that the bout's page opens with them. */
export const warmUp = (w?: Wrestler) => void Promise.all([picture(RING), w && firstLook(w)]).catch(() => undefined);
/** The ones for how it ends. They can wait until the two are at it; where the end is known, one of them has no need of the other's. */
export const lastLook = (w: Wrestler, won?: boolean) => pick(w, won === undefined ? ["win", "lost", "sit"] : won ? ["win"] : ["lost", "sit"]) as Promise<Partial<Look>>;
