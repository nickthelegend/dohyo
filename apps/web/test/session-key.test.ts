import { expect, it } from "vitest";
import { endsAt, keyState, nextLook } from "../src/lib/session-key";

const key = { validUntil: 1000, rooms: "NOW" };

it("a Rooms key is over at its last ledger, not only when a bet with it is refused", () => {
  expect([null, 0, 999, 1000, 90_000].map((l) => keyState(key, "NOW", l))).toEqual(["on", "on", "on", "over", "over"]);
});

it("a key for an earlier Rooms contract has moved, whether it's over or not; one from before there were two belongs to the first", () => {
  expect([10, 5000].map((l) => keyState({ ...key, rooms: "THEN" }, "NOW", l))).toEqual(["moved", "moved"]);
  expect(keyState({ validUntil: 1000 }, "NOW", 10, "THEN")).toBe("moved");
  expect(keyState({ validUntil: 1000 }, "THEN", 10, "THEN")).toBe("on");
  expect(keyState(null, "NOW", 10)).toBe("none");
});

it("looks again at the last ledger, and at least every five minutes", () => {
  expect([nextLook(1000, 990), nextLook(1000, 0), nextLook(1000, 1000)]).toEqual([50_000, 300_000, 5_000]);
  expect(endsAt(1000, 280, 7)).toBe(3_600_007);
  expect(endsAt(1000, 1200, 7)).toBe(7);
});
