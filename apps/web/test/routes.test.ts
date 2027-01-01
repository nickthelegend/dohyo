import { expect, it } from "vitest";
import { validNumber } from "../src/lib/routes";

for (const page of ["clash", "royale", "rooms", "squads", "live", "quick", "party", "calls"] as const) {
  it(`checks the ${page} number before a page can start a read`, () => {
    for (const id of ["abc", "", "-1", "0", "1.5", "1e3", " 1", "9".repeat(40)]) expect(validNumber(page, id)).toBe(false);
    expect(validNumber(page, "1")).toBe(true);
  });
}
it("keeps genuine v1 links and rejects overflowing room numbers", () => {
  expect(validNumber("squads", "1863306c")).toBe(true);
  expect(validNumber("rooms", "4294967296")).toBe(false);
});
