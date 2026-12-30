import { expect, test } from "vitest";
import { tape, trailing } from "../../src/index.js";

test("a trade counts by size, once, even on overlapping pages", () => {
  const large = { id: 1, t: 12, p: 10, size: 9 };
  const at = tape([{ id: 2, t: 300, p: 30, size: 1 }, large, large, { id: 3, t: 310, p: 4, size: 0 }]);
  expect(at(312)).toBe(12);
  expect(at(312.001)).toBe(30);
  expect(at(601)).toBeNull();
});
test("a trade exactly at the bell belongs to the next five minutes", () => {
  const at = tape([{ id: 1, t: 0, p: 5, size: 1 }, { id: 2, t: 300, p: 20, size: 2 }]);
  expect(at(0)).toBeNull();
  expect(at(300)).toBe(5);
  expect(at(600)).toBe(20);
  expect(tape([])(100)).toBeNull();
});
test("the candle fallback weights by volume and the fraction of the minute in view", () => {
  const row = (t: number, p: number, volume: number) => ({ t, o: p, h: p, l: p, c: p, volume });
  const rows = [row(0, 1, 6), row(60, 5, 1)];
  expect(trailing(rows, 330)).toBe(2);
  expect(trailing([row(0, 1, 0)], 60)).toBeNull();
});
