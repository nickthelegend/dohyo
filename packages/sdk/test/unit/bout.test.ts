import { describe, expect, it } from "vitest";
import { BEATS, PULL, TECHNIQUES, average, cardOf, fightPath, leadOf, pathOf, pullOf, technique, techniqueBy, trailing, type Minute } from "../../src/bout.js";

const won = (lead: (k: number) => number, by: "a" | "b" = "a") => technique(pathOf(lead), by);

describe("how a fight was won", () => {
  const paths: [string, (k: number) => number][] = [
    ["utchari", (k) => (k < 0.8 ? -0.8 : -0.8 + (k - 0.8) * 8.5)],
    ["hatakikomi", (k) => (k < 0.93 ? -0.3 : 0.4)],
    ["monoii", (k) => k * 0.1],
    ["oshitaoshi", (k) => Math.min(0.9, k * 3)],
    ["oshidashi", (k) => k * 0.6],
    // Behind for the first third, never close to the rope, and slowly past them.
    ["yorikiri", (k) => (k < 0.35 ? -0.2 : (k - 0.35) * 0.9)],
  ];
  it.each(paths)("%s", (id, lead) => {
    expect(won(lead)).toBe(id);
    // Seen from the other corner the same path has the same name.
    expect(won((k) => -lead(k), "b")).toBe(id);
  });
  it("knows six, each with a plain name", () => {
    expect(new Set(paths.map(([id]) => id))).toEqual(new Set(TECHNIQUES.map((t) => t.id)));
    expect(techniqueBy("utchari")?.en).toBe("Turned at the edge");
    expect(techniqueBy("nonsense")).toBeUndefined();
  });
  it("a tremble around the middle isn't being behind", () => {
    expect(won((k) => (k < 0.8 ? Math.sin(k * 300) * 0.029 : k * 0.5))).toBe("oshidashi");
  });
  it("every name comes from the time behind, never from how long a fight lasted", () => {
    // The same path, told in fewer and in more moments.
    for (const [id, lead] of paths) for (const n of [61, 241, 961]) expect(technique(Array.from({ length: n }, (_, i) => lead(i / (n - 1))), "a"), `${id} in ${n}`).toBe(id);
  });
  it("still names a win whose own path ends a hair behind", () => {
    expect(TECHNIQUES.map((t) => t.id)).toContain(won(() => -0.01));
  });
});

describe("the lead", () => {
  it("three quarters of the way at one pull, never quite the edge", () => {
    expect(leadOf(PULL, 0)).toBeCloseTo(0.76, 2);
    expect(leadOf(0, 1)).toBeLessThan(-0.99);
    expect(leadOf(0.3, 0.3)).toBe(0);
    expect(leadOf(0.4, 0, 0.8)).toBeCloseTo(leadOf(0.05, 0, 0.1));
  });
});

describe("the pull, from a day of prices", () => {
  const day = (f: (i: number) => number, n = 40) => new Map(Array.from({ length: n }, (_, i) => [300 * i, BigInt(Math.round(f(i) * 1e14))]));
  const up = day((i) => 100 * 1.001 ** i);
  const flat = day(() => 5);
  it("is the usual distance between the two at the end", () => {
    expect(pullOf(up, flat, 1, true)).toBeCloseTo(0.1, 3);
    expect(pullOf(up, flat, 6, true)).toBeCloseTo(0.6015, 3);
  });
  it("counts how each side was called", () => {
    const twin = day((i) => 7 * 1.001 ** i);
    // Both up on the same move: nothing between them, so the smallest pull. One down: twice the move.
    expect(pullOf(up, twin, 1, true)).toBe(0.02);
    expect(pullOf(up, twin, 1, false)).toBeCloseTo(0.2, 3);
    expect(pullOf(up, null, 1, false)).toBeCloseTo(0.2, 3);
  });
  it("says nothing with too few prices", () => {
    expect(pullOf(day(() => 1, 8), flat, 1, true)).toBeNull();
    expect(pullOf(up, new Map(), 1, true)).toBeNull();
  });
});

describe("the path of a real fight", () => {
  const start = 1_800_000_000;
  const rows = (price: (min: number) => number, from = -6, to = 5): Minute[] =>
    Array.from({ length: to - from }, (_, i) => {
      const p = price(from + i);
      return { t: start + (from + i) * 60, o: p, h: p, l: p, c: p };
    });
  const flat = rows(() => 10);
  it("reads the average of the five minutes before, like Reflector", () => {
    const r = rows((m) => (m < 0 ? 100 : 110));
    expect(trailing(r, start)).toBe(100);
    expect(trailing(r, start + 150)).toBeCloseTo(105);
    expect(trailing(r, start + 300)).toBe(110);
    expect(average(r, start + 6_000, start + 6_060)).toBeNull();
  });
  it("starts even, ends at the contract's scores, and always has the same number of points", () => {
    const p = fightPath({ rows: rows((m) => (m < 0 ? 100 : 100.1)), up: true, score: 0.13 }, { rows: flat, up: false, score: 0 }, start, start + 300)!;
    expect(p).toHaveLength(BEATS);
    expect(p[0]).toBe(0);
    expect(p[BEATS - 1]).toBeCloseTo(leadOf(0.13, 0));
    expect(technique(p, "a")).toBe("oshitaoshi");
  });
  it("a call down turns the line around", () => {
    const a = rows((m) => (m < 0 ? 100 : 100.1));
    const p = fightPath({ rows: a, up: false, score: -0.1 }, { rows: flat, up: true, score: 0 }, start, start + 300)!;
    expect(p[BEATS - 1]).toBeLessThan(-0.6);
  });
  it("is null without the minutes", () => {
    expect(fightPath({ rows: [], up: true, score: 1 }, { rows: flat, up: true, score: 0 }, start, start + 300)).toBeNull();
    expect(fightPath({ rows: rows(() => 1, -6, 0), up: true, score: 1 }, { rows: flat, up: true, score: 0 }, start, start + 1_800)).toBeNull();
  });
});

describe("the card of fifteen", () => {
  const run = (n: number, w: (i: number) => boolean = () => true) => Array.from({ length: n }, (_, i) => w(i));
  it("is empty before the first fight", () => {
    expect(cardOf([])).toEqual({ bouts: [], wins: 0, losses: 0, left: 15, up: false });
  });
  it("moves up at the eighth win, not before", () => {
    expect(cardOf(run(9, (i) => i !== 3))).toMatchObject({ wins: 8, losses: 1, left: 6, up: true });
    expect(cardOf(run(15, (i) => i % 2 === 1))).toMatchObject({ wins: 7, losses: 8, left: 0, up: false });
  });
  it("a full card stays until the next fight, which starts a new one", () => {
    expect(cardOf(run(15)).bouts).toHaveLength(15);
    expect(cardOf([...run(15), false])).toMatchObject({ bouts: [false], wins: 0, left: 14 });
    expect(cardOf(run(31)).bouts).toHaveLength(1);
  });
});
