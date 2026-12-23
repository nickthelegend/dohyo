import { describe, expect, it } from "vitest";
import { withNewer } from "../src/lib/thread";

const ids = (...n: number[]) => n.map((id) => ({ id }));
describe("a channel that is being read while people talk", () => {
  it("keeps what the stream brought after the page was read", () => {
    expect(withNewer(ids(1, 2, 3), ids(4, 5))).toEqual(ids(1, 2, 3, 4, 5));
  });
  it("shows nothing twice", () => {
    expect(withNewer(ids(1, 2, 3), ids(2, 3, 4))).toEqual(ids(1, 2, 3, 4));
  });
  it("keeps yours that are still on their way", () => {
    expect(withNewer(ids(7, 8), ids(6, 8, 9, -1))).toEqual(ids(7, 8, 9, -1));
  });
});
