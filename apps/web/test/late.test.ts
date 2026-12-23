import { expect, it } from "vitest";
import { isLate, lateWords } from "../src/lib/late";

const bell = 1_798_000_200;

it("a result is late two minutes after the last bell, not before", () => {
  expect([0, 60, 119, 120, 5_000].map((s) => isLate(bell, bell + s))).toEqual([false, false, false, true, true]);
});

it("says whose stake is safe and what it's paid from, and never when", () => {
  expect(lateWords(bell, bell + 300, true).join(" ")).toBe("The result is late. Your stake is safe, and it's paid from the bell's prices.");
  expect(lateWords(bell, bell + 300, false).join(" ")).toBe("The result is late. The stakes are safe, and they're paid from the bell's prices.");
  expect(lateWords(bell, bell + 300, true, "deal").join(" ")).toBe("The deal is late. Your stake is safe.");
});

it("doesn't speak of the bell's prices once the oracle has dropped them", () => {
  expect(lateWords(bell, bell + 90_000, true).join(" ")).toBe("The result is late. Your stake is safe.");
});
