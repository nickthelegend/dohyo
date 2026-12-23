import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look } from "../src/bout/cut";
import { createBout, type Options } from "../src/bout/engine";
import { SALT } from "../src/bout/salt";
import measured from "./fighters.json";

/** The engine on a canvas that draws nothing, with its clock wound by hand. The sizes are those of the real drawings. */
const lookOf = (name: keyof typeof measured) => Object.fromEntries(Object.entries(measured[name]).map(([p, c]) => [p, { ...c, img: { name: `${name}-${p}` } }])) as unknown as Look;
const NAMES = Object.keys(measured) as (keyof typeof measured)[];

let clock = 0;
let next: ((t: number) => void) | null = null;
const wind = (s: number, step = 1 / 60) => {
  for (let t = 0; t < s; t += step) {
    clock += step * 1000;
    const f = next;
    next = null;
    f?.(clock);
  }
};
/** The same dice in every run, so two bouts can be compared. */
const dice = (seed: number) => vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
let sheet = [1000, 500];
/** Every colour the canvas was given. */
let inks = new Set<unknown>();
const paper = () => {
  const ink: unknown = new Proxy(() => undefined, { get: (_, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined), set: (_, k, v) => (k === "fillStyle" && inks.add(v), true) });
  return { getContext: () => ink, clientWidth: sheet[0], clientHeight: sheet[1], width: 0, height: 0 } as unknown as HTMLCanvasElement;
};
const ring = (o: Partial<Options> = {}) => createBout(paper(), { ring: {} as HTMLImageElement, a: lookOf("hana"), b: lookOf("iwao"), ...o });
/** Straight into the middle of it, at a score. */
const at = (lead: number, o?: Partial<Options>) => {
  const b = ring(o);
  b.score(lead);
  b.to("live", { cut: true });
  return b;
};

beforeEach(() => {
  clock = 1_000;
  next = null;
  sheet = [1000, 500];
  inks = new Set();
  vi.stubGlobal("requestAnimationFrame", (f: (t: number) => void) => ((next = f), 1));
  vi.stubGlobal("cancelAnimationFrame", () => (next = null));
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("DOMRect", class { constructor(public x: number, public y: number, public width: number, public height: number) {} });
  vi.stubGlobal("document", { createElement: paper });
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  dice(11);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the bout's engine", () => {
  it("meets palm to palm whoever stands there, wherever the score puts them", () => {
    for (const p of NAMES)
      for (const q of NAMES)
        for (const lead of [-1, 0, 1]) {
          const b = at(lead, { a: lookOf(p), b: lookOf(q), pace: 0.2 });
          wind(3);
          expect(Math.abs(b.see().gap), `${p} against ${q} at ${lead}`).toBeLessThan(26);
          b.stop();
        }
  });
  it("keeps both inside the rope as long as it lasts, even a mile ahead", () => {
    for (const p of NAMES)
      for (const lead of [-1, 1]) {
        const b = at(lead, { a: lookOf(p), b: lookOf(p), pace: 1 });
        let far = 0;
        for (let i = 0; i < 40; i++) wind(0.25), (far = Math.max(far, Math.abs(b.see().slip)));
        expect(b.see().phase).toBe("live");
        // One shove past the score and back, never out of the ring.
        expect(far, `${p} at ${lead}`).toBeLessThan(75);
        b.stop();
      }
  });
  it("throws the salt each of them has earned, and moves nobody by it", () => {
    const bout = (salts?: [0 | 1 | 2 | 3, 0 | 1 | 2 | 3]) => {
      dice(11);
      clock = 1_000;
      inks = new Set();
      const b = ring({ pace: 1 });
      if (salts) b.salts(...salts);
      b.to("ready");
      wind(2.8);
      const { a, b: other, lead } = b.see();
      b.stop();
      return { colours: [...inks].filter((c) => Object.values(SALT).flat().includes(c as string)).sort(), at: [a!.x, other!.x, lead] };
    };
    const plain = bout();
    expect(plain.colours).toEqual(["#ffffff"]);
    const dressed = bout([1, 2]);
    expect(dressed.colours).toEqual([...SALT[1], ...SALT[2]].sort());
    expect(dressed.at).toEqual(plain.at);
  });
  it("shows every head below the names and every foot above the lower edge, on a phone and on a desk", () => {
    const out: string[] = [];
    for (const [w, h, names] of [[390, 367, 78], [390, 340, 126], [390, 300, 132], [1205, 510, 100], [1205, 465, 92]])
      for (const p of NAMES)
        for (const q of NAMES) {
          sheet = [w, h];
          const b = ring({ a: lookOf(p), b: lookOf(q), pace: 0.2 });
          b.under(names);
          const check = (what: string, below = names) => {
            const x = b.see();
            if (x.top < below - 2) out.push(`${what}: ${p} and ${q} reach ${(below - x.top).toFixed(0)} px into the names at ${w}x${h}`);
            if (x.low > h - 2) out.push(`${what}: ${p} and ${q} are cut off below by ${(x.low - h).toFixed(0)} px at ${w}x${h}`);
            for (const m of [x.a!, x.b!]) if (m.head.x < -2 || m.head.x + m.head.width > w + 2) out.push(`${what}: the face of ${m === x.a ? p : q} against ${m === x.a ? q : p} is outside at ${w}x${h}`);
          };
          b.to("rest", { cut: true });
          wind(1.5);
          check("waiting");
          for (const lead of [-1, 0, 1]) {
            b.score(lead);
            b.to("live", { cut: true });
            wind(3);
            check(`fighting at ${lead}`);
          }
          b.end("b", true);
          wind(0.1);
          // The names are gone by then; the bar with the way back stays at the sides.
          b.under(0);
          wind(4);
          if (!lookOf(q).win!.air) check("afterwards", 0);
          b.stop();
        }
    expect(out).toEqual([]);
  }, 60_000);
  it("whoever is thrown stays in the picture with head and feet, all the way down", () => {
    const out: string[] = [];
    let highest = 0;
    for (const [w, h] of [[390, 398], [390, 367], [768, 420], [823, 480], [823, 420], [1204, 510], [1204, 450]])
      for (const p of NAMES)
        for (const side of ["a", "b"] as const) {
          sheet = [w, h];
          const loser = lookOf(p);
          const b = side === "a" ? at(0.6, { a: lookOf("hana"), b: loser }) : at(-0.6, { a: loser, b: lookOf("hana") });
          wind(2);
          b.end(side);
          let [top, sides] = [0, 0];
          for (let t = 0; t < 1.45; t += 1 / 60) {
            wind(1 / 60);
            const x = b.see();
            top = Math.max(top, -x.top);
            sides = Math.max(sides, -x.left, x.right - w);
            highest = Math.max(highest, h * 0.5 - x.top);
          }
          if (top > 1) out.push(`${p} loses ${top.toFixed(0)} px at the top at ${w}x${h}`);
          if (sides > 1) out.push(`${p} loses ${sides.toFixed(0)} px at the side at ${w}x${h}`);
          b.stop();
        }
    expect(out).toEqual([]);
    // And it is still a throw, not a fall.
    expect(highest).toBeGreaterThan(150);
  }, 60_000);
  it("the winner's fist stays below the words through every jump, and on a tall screen one of the jumps is a big one", () => {
    const out: string[] = [];
    for (const [w, h, names] of [[390, 398, 0], [390, 398, 142], [390, 342, 0], [823, 420, 0], [1204, 510, 0], [1204, 450, 0], [823, 460, 136], [1204, 450, 88]])
      for (const p of NAMES)
        for (const side of ["a", "b"] as const) {
          sheet = [w, h];
          const b = side === "a" ? at(0.6, { a: lookOf(p), b: lookOf("sugi") }) : at(-0.6, { a: lookOf("sugi"), b: lookOf(p) });
          b.under(names);
          b.end(side);
          wind(1.76);
          let [top, high, feet] = [0, 0, 0];
          for (let t = 1.76; t < 9; t += 1 / 60) {
            // In practice nothing stands up there any more after the words over the throw.
            if (names === 88 && t >= 2.1) b.under(0);
            wind(1 / 60);
            const x = b.see();
            top = Math.max(top, (names === 88 && t >= 2.1 ? 0 : names) - x.top);
            high = Math.max(high, x.hop);
            // On a tall screen the winner has the picture alone for a while. On a wide one the loser never leaves it.
            if (w > h * 1.7 ? t > 3 : t > 7) feet = Math.max(feet, x.low - h);
          }
          if (top > 1) out.push(`${p} goes ${top.toFixed(0)} px over the edge or into the words at ${w}x${h}`);
          if (feet > 3) out.push(`${p} wins and somebody's feet are ${feet.toFixed(0)} px below the picture at ${w}x${h}`);
          if (w < h * 1.7 && high < 100) out.push(`${p} jumps only ${high.toFixed(0)} units at ${w}x${h}`);
          b.stop();
        }
    expect(out).toEqual([]);
  }, 60_000);
  it("a tap on Cheer moves nobody", () => {
    const run = (cheers: boolean) => {
      dice(3);
      clock = 1_000;
      const b = at(0.3, { pace: 1 });
      const xs: number[] = [];
      // The drops of sweat use the dice too, so the two runs get dice of their own after each cheer.
      for (let i = 0; i < 30; i++) {
        dice(100 + i);
        if (cheers) b.cheer("a", 5), b.cheer("a", 6);
        dice(100 + i);
        wind(0.2);
        xs.push(b.see().slip);
      }
      b.stop();
      return xs;
    };
    expect(run(true)).toEqual(run(false));
  });
  it("throws out whoever the caller says, not whoever the score favours", () => {
    for (const side of ["a", "b"] as const) {
      const b = at(side === "a" ? -0.9 : 0.9);
      wind(1);
      b.end(side);
      wind(0.6);
      expect(b.see()[side === "a" ? "b" : "a"]!.pose).toBe("lost");
      wind(7);
      expect(b.see()[side]!.pose).toBe("win");
      expect(b.see()[side === "a" ? "b" : "a"]!.pose).toBe("sit");
      b.stop();
    }
  });
  it("nobody flies in a draw", () => {
    const b = at(0.4);
    wind(1);
    b.to("even");
    wind(5);
    expect([b.see().a!.pose, b.see().b!.pose]).toEqual(["ready", "ready"]);
  });
  it("opened late, it shows how things stand and plays nothing again", () => {
    const heard: string[] = [];
    const live = at(0.7, { on: (k) => heard.push(k) });
    expect(Math.abs(live.see().slip)).toBeLessThan(1);
    live.stop();
    const over = ring({ on: (k) => heard.push(k) });
    over.end("b", true);
    expect([over.see().a!.pose, over.see().b!.pose]).toEqual(["sit", "win"]);
    wind(0.2);
    expect(heard).toEqual([]);
  });
  it("back after ten minutes in another tab, they are within one shove of the score", () => {
    const b = at(-0.9, { pace: 0.22 });
    wind(2);
    // Nothing is drawn while it's hidden; the score goes on.
    clock += 600_000;
    b.score(0.9);
    wind(0.02);
    expect(Math.abs(b.see().slip)).toBeLessThanOrEqual(46);
    expect(b.see().bits).toBe(0);
  });
  it("back after the whole bout went by, whoever lost is thrown from where the score ended", () => {
    const heard: string[] = [];
    const b = ring({ on: (k) => heard.push(k) });
    b.to("ready");
    wind(1);
    clock += 60_000;
    b.score(0.8);
    b.end("a");
    wind(0.02);
    expect(Math.abs(b.see().slip)).toBeLessThan(1);
    wind(3);
    // The rest of it isn't lost: they land, and the hall answers.
    expect(heard).toContain("land");
    expect(heard).toContain("crowd");
  });
  it("without movement they stand where the score puts them, and nothing flies about", () => {
    const b = at(0, { still: true });
    b.score(0.8);
    wind(2);
    expect(b.see().bits).toBe(0);
    b.end("a");
    wind(1);
    expect([b.see().a!.pose, b.see().b!.pose, b.see().bits]).toEqual(["win", "sit", 0]);
  });
  it("an hour of a real fight is quieter than half a minute of practice", () => {
    const shoves = (pace: number) => {
      let n = 0;
      dice(5);
      const b = at(0.2, { pace, on: (k) => k === "shove" && n++ });
      wind(60);
      b.stop();
      return n;
    };
    expect(shoves(0.22)).toBeLessThan(shoves(1) / 2);
    expect(shoves(0.22)).toBeGreaterThan(5);
  });
});
