import { describe, expect, it } from "vitest";
import { pct } from "../src/lib/pct";
import { passing, settled, type Passing, type Places } from "../src/lib/passing";

const place = (o: Partial<Places>): Places => ({ ax: 300, ay: 80, bx: 300, by: 160, room: 62, least: 31, ...o });

describe("the two faces at the ends of the lines", () => {
  const walk = (from: Places, to: Places, dt: number) => {
    let p: Passing = passing(null, from, 0);
    const seen = [p];
    for (let i = 0; i < 400 && !settled(p, to); i++) seen.push((p = passing(p, to, dt)));
    expect(settled(p, to)).toBe(true);
    return seen;
  };
  const FACE = 54;

  it("never touch while they change places, wherever that happens and however slow the computer is", () => {
    for (const x of [31, 40, 300])
      for (const gap of [62, 90, 200])
        for (const dt of [1 / 120, 1 / 60, 1 / 20]) {
          const seen = walk(place({ ax: x, bx: x, ay: 100, by: 100 + gap }), place({ ax: x + 4, bx: x + 4, ay: 100 + gap, by: 100 }), dt);
          for (const { places: p } of seen) {
            expect(Math.hypot(p.ax - p.bx, p.ay - p.by)).toBeGreaterThanOrEqual(61.9);
            expect(p.ax).toBeGreaterThanOrEqual(31);
            // Words that can be read are never at the height of the other's words or face.
            if (p.says > 0) expect(Math.abs(p.ay - p.by)).toBeGreaterThan(FACE * 0.94);
          }
          const last = seen[seen.length - 1].places;
          expect(last.ay).toBeGreaterThan(last.by);
          expect(last.says).toBe(1);
        }
  });
  it("turn back halfway without a jump when the lead does", () => {
    const [one, two] = [place({}), place({ ay: 160, by: 80 })];
    let p = passing(null, one, 0);
    let was = p.places;
    for (let i = 0; i < 90; i++) {
      p = passing(p, i % 24 < 12 ? two : one, 1 / 60);
      expect(Math.hypot(p.places.ax - was.ax, p.places.ay - was.ay)).toBeLessThan(16);
      was = p.places;
    }
  });
  it("stand still when nothing changes", () => {
    const p = passing(null, place({}), 0);
    expect(passing(p, place({}), 1 / 60).places).toEqual(p.places);
    expect(p.places).toEqual({ ax: 300, ay: 80, bx: 300, by: 160, says: 1 });
  });
});

describe("a move on the screen", () => {
  it("has a sign only when there is something left of it", () => {
    expect([-0.0004, 0.0004, 0, -0, -0.0006, 0.0006, -1.2, null].map(pct)).toEqual(["0.000%", "0.000%", "0.000%", "0.000%", "−0.001%", "+0.001%", "−1.200%", "–"]);
  });
});
