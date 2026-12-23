import { describe, expect, it } from "vitest";
import { preview, withNewer } from "../src/lib/thread";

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

describe("a message in a few words", () => {
  const card = { kind: "clash", id: "155" } as never;
  it("is its text, else what it carries, never an empty line for a card", () => {
    expect(preview({ text: "gladly", card })).toBe("gladly");
    expect(preview({ text: "", sticker: "bout/charge" })).toBe("Sticker");
    expect(preview({ text: "", card })).toBe("A fight");
    expect(preview({ text: "" })).toBe("");
  });
});
