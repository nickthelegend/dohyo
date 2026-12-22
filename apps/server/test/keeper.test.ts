import { describe, expect, it } from "vitest";
import { KEEPER_CAP, SEASON_ERRORS, SentError, explain, withMargin } from "@agon/sdk";
import { isFinal } from "../src/keeper.ts";

const failure = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("it was meant to fail");
};

describe("a season record that failed", () => {
  it("is tried again when it was too dear, or testnet never answered", () => {
    expect(isFinal(failure(() => withMargin(KEEPER_CAP + 1n, KEEPER_CAP)))).toBe(false);
    expect(isFinal(explain(new SentError("ab", "timeout"), SEASON_ERRORS))).toBe(false);
  });
  it("is left alone once the contract itself has said no", () => {
    expect(isFinal(explain("HostError: Error(Contract, #4)", SEASON_ERRORS))).toBe(true);
  });
});
