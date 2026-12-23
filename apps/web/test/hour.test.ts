import { describe, expect, it } from "vitest";
import { technique } from "@dohyo/sdk";
import { closes, hourOf, lineAt, moveAt, pullFrom, taleOf, type Hour } from "../src/bout/hour";

const START = 1_760_000_400;
/** Minutes that close at the given prices; the first one closes at `from`. */
const rows = (from: number, ps: number[]) => ps.map((c, i) => ({ t: from - 60 + i * 60, o: c, h: c, l: c, c }));
const flat = (n: number, p = 100) => Array.from({ length: n }, () => p);
const hour = (a: number[], b: number[], pull = 0.5): Hour => ({ start: START, a: { symbol: "BTC", before: flat(61), hour: a }, b: { symbol: "ETH", before: flat(61), hour: b }, pull });

describe("the hour of a practice bout", () => {
  it("has a price for every minute, both bells included", () => {
    const h = hourOf({ symbol: "BTC", rows: rows(START - 3_600, Array.from({ length: 121 }, (_, i) => i + 1)) }, { symbol: "ETH", rows: rows(START - 3_600, flat(121)) }, START)!;
    expect(h.a.before).toHaveLength(61);
    expect(h.a.hour).toHaveLength(61);
    // The price at the bell ends the hour before and opens this one.
    expect(h.a.before[60]).toBe(61);
    expect(h.a.hour[0]).toBe(61);
    expect(h.a.hour[60]).toBe(121);
  });
  it("carries a price over a quiet minute, and refuses an hour with holes", () => {
    const all = rows(START, flat(61).map((p, i) => p + i));
    expect(closes(all.filter((_, i) => i !== 7), START, START + 3_600)![7]).toBe(106);
    expect(closes(all.filter((_, i) => i < 7 || i > 11), START, START + 3_600)).toBeNull();
    // Nothing to carry over at the very start.
    expect(closes(all.slice(1), START, START + 3_600)).toBeNull();
  });
  it("scores like the contract: the move since the bell, flipped for Down", () => {
    const p = [100, ...flat(59, 101), 102];
    expect(moveAt(p, true, 0)).toBeCloseTo(0, 12);
    expect(moveAt(p, true, 1)).toBeCloseTo(2, 12);
    expect(moveAt(p, false, 1)).toBeCloseTo(-2, 12);
    expect(moveAt(p, true, 30 / 60)).toBeCloseTo(1, 12);
    const l = lineAt(p, true, 0.5);
    expect(l[0]).toEqual({ t: 0, v: 0 });
    expect(l[l.length - 1].t).toBe(1_800);
    expect(lineAt(p, true, 1)).toHaveLength(61);
  });
  it("the last price decides, and level is nobody's", () => {
    const [upward, still] = [Array.from({ length: 61 }, (_, i) => 100 + i / 60), flat(61)];
    expect(taleOf(hour(upward, still), { a: true, b: true }).winner).toBe("a");
    expect(taleOf(hour(upward, still), { a: false, b: true }).winner).toBe("b");
    expect(taleOf(hour(still, still), { a: true, b: false }).winner).toBeNull();
    // Ahead for 59 minutes counts for nothing.
    expect(taleOf(hour([...upward.slice(0, 60), 99], still), { a: true, b: true }).winner).toBe("b");
  });
  it("the lead at the end belongs to the winner, whatever the hour", () => {
    let seed = 7;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    const walk = () => Array.from({ length: 60 }, () => r() * 0.4).reduce((s, d) => [...s, s[s.length - 1] * (1 + d / 100)], [100]);
    for (let i = 0; i < 300; i++) {
      const h = hour(walk(), walk());
      h.pull = pullFrom(h.a.hour, h.b.hour, true);
      const t = taleOf(h, { a: true, b: true });
      expect(t.path).toHaveLength(241);
      expect(Math.sign(t.path[240])).toBe(t.winner === "a" ? 1 : -1);
      expect(Math.max(...t.path.map(Math.abs))).toBeLessThanOrEqual(1);
      expect(technique(t.path, t.winner!)).toBeTruthy();
      // Told again from the same hour, it is the same story.
      expect(taleOf(h, { a: true, b: true }).path).toEqual(t.path);
    }
  });
  it("a lively hour before makes a wider ring", () => {
    const wavy = (k: number) => Array.from({ length: 61 }, (_, i) => 100 + (i % 2) * k);
    expect(pullFrom(wavy(0.4), flat(61), true)).toBeGreaterThan(pullFrom(wavy(0.1), flat(61), true));
    expect(pullFrom(flat(61), flat(61), true)).toBe(0.02);
    // Two coins that move alike stay close when both go up, and part when one is called Down.
    expect(pullFrom(wavy(0.4), wavy(0.4), true)).toBe(0.02);
    expect(pullFrom(wavy(0.4), wavy(0.4), false)).toBeGreaterThan(1);
  });
});
