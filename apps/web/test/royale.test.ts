import { expect, it } from "vitest";
import { roundLine } from "../src/lib/royale";

const rows = Array.from({ length: 15 }, (_, i) => {
  const price = i < 5 ? 100 : i < 10 ? 110 : 50;
  return { t: i * 60, o: price, h: price, l: price, c: price };
});
it("compares the rolling average with the opening bell, then stops at the knockout", () => {
  const line = roundLine(rows, 300, 900);
  expect(line[0]).toEqual({ t: 300, v: 0 });
  expect(line.at(-1)?.t).toBe(600);
  expect(line.at(-1)?.v).toBeCloseTo(10);
  expect(roundLine(rows, 600, 623).at(-1)?.v).toBeLessThan(0);
  expect(roundLine(rows, 600, 623).at(-1)?.t).toBe(623);
});
it("leaves a missing opening or an untraded round blank", () => {
  expect(roundLine(rows.slice(5), 300, 400)).toEqual([]);
  expect(roundLine(rows.slice(0, 5), 300, 400)).toEqual([]);
});
