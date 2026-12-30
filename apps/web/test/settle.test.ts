import { expect, test } from "vitest";
import { glide, reversed } from "../src/lib/settle";

const line = (v: number) => [{ t: 0, v: 0 }, { t: 300, v }];
const race = { a: line(1), b: line(-1), span: 300, aNow: 1, bNow: -1, line: true, final: false };

test("the lines and ring travel together and never mark an unpaid lead final", () => {
  const halfway = glide(race, -1, 1, 0.5, false);
  expect(halfway.aNow).toBe(0);
  expect(halfway.b.at(-1)?.v).toBe(halfway.bNow);
  expect(glide(race, -1, 1, 1, false).final).toBe(false);
  expect(glide(race, -1, 1, 0.5, true).final).toBe(false);
  expect(glide(race, -1, 1, 1, true)).toMatchObject({ aNow: -1, bNow: 1, final: true });
});
test("a reversal needs two estimates at the bell and a different winner", () => {
  expect(reversed(race, -1, 1)).toBe(true);
  expect(reversed(race, 1, 0)).toBe(false);
  expect(reversed(race, 0, 0)).toBe(false);
  expect(reversed({ ...race, b: [] }, -1, 1)).toBe(false);
});
