import { describe, expect, it } from "vitest";
import { SEASON_ERRORS, SentError, WALLET_LIMIT, explain, plan } from "@dohyo/sdk";
import { WeeklyPrize, prizeAmount } from "../src/prize.ts";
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
    expect(isFinal(failure(() => plan(WALLET_LIMIT + 1n, 0n)))).toBe(false);
    expect(isFinal(explain(new SentError("ab", "timeout"), SEASON_ERRORS))).toBe(false);
  });
  it("is left alone once the contract itself has said no", () => {
    expect(isFinal(explain("HostError: Error(Contract, #4)", SEASON_ERRORS))).toBe(true);
  });
});


describe("weekly test XLM funding policy", () => {
  const amount = 1_000_000_000n;
  const empty = { closed_at: 0n, pot: 0n, sponsors: [] };
  it("defaults to 100, accepts fractions and rejects invalid settings", () => {
    expect(prizeAmount()).toBe(amount);
    expect(prizeAmount("0.1")).toBe(1_000_000n);
    for (const setting of ["-1", "0.01", "bad", "1.2.3"]) expect(() => prizeAmount(setting)).toThrow();
  });
  it("skips disabled, full, closed and previously sponsored weeks after restart", async () => {
    const never = async (): Promise<never> => { throw Error("unexpected payment"); };
    await new WeeklyPrize().check(1n, 0, "keeper", "0", never, never);
    for (const pot of [{ ...empty, pot: amount }, { ...empty, closed_at: 1n }, { ...empty, sponsors: [{ who: "keeper", amount: 1n }] }]) {
      await new WeeklyPrize().check(1n, 0, "keeper", undefined, async () => pot, never);
    }
  });
  it("a competing loop sees the sponsor even if the configured amount increases", async () => {
    // Exercise the policy callbacks only. Stellar sequence enforcement is a separate network check.
    let sponsored = false;
    const read = async () => ({ ...empty, pot: 5n, sponsors: sponsored ? [{ who: "keeper", amount }] : [] });
    let contributions = 0;
    const run = (setting: string) => new WeeklyPrize().check(1n, 0, "keeper", setting, read, async (value, check) => {
      if (setting === "200") await first;
      await check();
      expect(value).toBe(amount);
      contributions++;
      sponsored = true;
      return { hash: "" };
    });
    const first: Promise<unknown> = run("100");
    await expect(run("200")).rejects.toThrow("already funded");
    await run("200");
    expect(contributions).toBe(1);
  });
  it("checks again after building, throttles failures and rechecks at rollover", async () => {
    const prize = new WeeklyPrize();
    let reads = 0;
    const read = async () => ({ ...empty, pot: ++reads === 1 ? 5n : amount });
    await expect(prize.check(1n, 0, "keeper", undefined, read, async (value, check) => {
      expect(value).toBe(amount);
      await check();
      throw Error("unexpected payment");
    })).rejects.toThrow("already funded");
    const short = async (): Promise<never> => { throw Error("Not enough XLM"); };
    await prize.check(1n, 299, "keeper", undefined, read, short);
    expect(reads).toBe(2);
    await expect(prize.check(2n, 299, "keeper", undefined, async () => empty, short)).rejects.toThrow("Not enough");
    await prize.check(2n, 300, "keeper", undefined, async () => empty, short);
  });
});
