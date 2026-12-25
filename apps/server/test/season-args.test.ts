/** `pnpm close:season` pays out a pot. It does so only when it is told to in so many words. */
import { describe, expect, it } from "vitest";
import { seasonArgs } from "../../../scripts/season-args.ts";

describe("pnpm close:season", () => {
  it("only looks without --close", () => {
    expect(seasonArgs([])).toEqual({ close: false, running: false, set: undefined });
    expect(seasonArgs(["--look"]).close).toBe(false);
    expect(seasonArgs(["--running", "--set", "two"])).toEqual({ close: false, running: true, set: "two" });
  });
  it("closes with --close", () => expect(seasonArgs(["--close", "--set", "two"])).toEqual({ close: true, running: false, set: "two" }));
  it("stops at a flag it doesn't know and at two that don't go together", () => {
    for (const bad of [["--colse"], ["--close", "--look"], ["--close", "--running"], ["--set"], ["--set", "--close"]]) expect(() => seasonArgs(bad)).toThrow();
  });
});
