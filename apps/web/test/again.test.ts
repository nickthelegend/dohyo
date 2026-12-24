import { describe, expect, it } from "vitest";
import { LONG, RITUAL, canWatchAgain, clockAt, raceAt } from "../src/lib/replay";
import type { Race } from "../src/lib/live";

const start = 1_798_000_200;
/** A line that wanders and ends at the score the contract settled on. */
const line = (score: number, k: number) => Array.from({ length: 61 }, (_, i) => ({ t: i * 5, v: (score * i) / 60 + Math.sin((i / 60) * Math.PI * k) * 0.1 })).map((p, i) => (i === 60 ? { ...p, v: score } : p));
const race: Race = { a: line(0.388, 7), b: line(-0.142, 11), aNow: 0.388, bNow: -0.142, final: true, span: 300, line: true };

describe("a finished fight watched again", () => {
  it("runs four seconds up to the bell and then the whole fight in sixteen, however long it was", () => {
    expect(clockAt(0, start, 300)).toBe(start - RITUAL);
    expect(clockAt(RITUAL, start, 300)).toBe(start);
    expect(clockAt(RITUAL + LONG / 2, start, 300)).toBe(start + 150);
    expect(clockAt(RITUAL + LONG / 2, start, 3_600)).toBe(start + 1_800);
    expect(clockAt(RITUAL + LONG + 9, start, 3_600)).toBe(start + 3_600);
  });
  it("shows nothing of what comes later, and never says it is decided", () => {
    for (const t of [1, 33.3, 150, 299]) {
      const r = raceAt(race, t);
      expect(r.final).toBe(false);
      expect(Math.max(...r.a.map((p) => p.t), ...r.b.map((p) => p.t))).toBe(t);
      expect([r.aNow, r.bNow]).toEqual([r.a.at(-1)!.v, r.b.at(-1)!.v]);
    }
  });
  it("goes along the fight's own points and ends at the contract's two scores", () => {
    const r = raceAt(race, 300);
    expect(r.a.slice(0, -1)).toEqual(race.a.slice(0, -1));
    expect([r.aNow, r.bNow]).toEqual([0.388, -0.142]);
    // Between two points it runs from one to the other.
    expect(raceAt(race, 7.5).aNow).toBeCloseTo((race.a[1].v + race.a[2].v) / 2, 9);
  });
  it("has no scores before the opening bell", () => {
    expect(raceAt(race, -2)).toMatchObject({ a: [], b: [], aNow: null, bNow: null });
  });
  it("is offered only for a fight that has two lines and a result", () => {
    expect(canWatchAgain(race)).toBe(true);
    expect(canWatchAgain({ ...race, final: false })).toBe(false);
    expect(canWatchAgain({ ...race, b: [] })).toBe(false);
  });
});
