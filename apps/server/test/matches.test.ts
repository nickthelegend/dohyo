import { describe, expect, it } from "vitest";
import { market } from "@dohyo/sdk";
import { Matches, fits, nextPair, type Waiting } from "../src/matches.ts";

const isHouse = (a: string) => a.startsWith("bot");
const squad = (id: string, symbol: string, up: boolean, over: Partial<Waiting> & { members?: string[] } = {}): Waiting => ({
  squad: { id, name: id, vault: `vault-${id}`, members: over.members ?? [`${id}-1`, `${id}-2`, "bot-1"], keys: new Map() },
  side: { market: { feed: market(symbol).feed, symbol }, up },
  by: `${id}-1`,
  stake: 2,
  since: 0,
  seen: 0,
  ...over,
});

describe("squad against squad", () => {
  it("pairs two squads with the same stake and different calls, even with the same house bot", () => {
    expect(fits(squad("a", "ETH", true), squad("b", "BTC", true), isHouse)).toBe(true);
    expect(fits(squad("a", "ETH", true), squad("b", "ETH", false), isHouse)).toBe(true);
  });

  it("refuses an old squad before queuing a rival or preparing a vote", async () => {
    const matches = new Matches(isHouse, async () => { throw new Error("Unexpected vote."); }, () => {}, async () => false, () => null);
    const old = squad("old", "ETH", true, { members: ["person", "bot-1", "bot-2"] });
    await expect(matches.wait(old.squad, "person", "ETH", true, 2)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    expect(matches.list()).toEqual([]);
  });

  it("never pairs another stake, the same call, one squad with itself, or a person with themselves", () => {
    const a = squad("a", "ETH", true);
    expect(fits(a, squad("b", "BTC", true, { stake: 5 }), isHouse)).toBe(false);
    expect(fits(a, squad("b", "ETH", true), isHouse)).toBe(false);
    expect(fits(a, squad("a", "BTC", true), isHouse)).toBe(false);
    expect(fits(a, squad("b", "BTC", true, { members: ["b-1", "a-1", "bot-1"] }), isHouse)).toBe(false);
  });

  it("never pairs two whose coins would only tie, and lets each meet somebody else", () => {
    const still = (a: string, b: string | null) => ([a, b].sort().join() === "EUR,GBP" ? "They hardly move." : null);
    const [eur, gbp, btc] = [squad("eur", "EUR", true, { since: 1 }), squad("gbp", "GBP", true, { since: 2 }), squad("btc", "BTC", true, { since: 3 })];
    expect(fits(eur, gbp, isHouse, still)).toBe(false);
    expect(nextPair([eur, gbp, btc], 40, isHouse, still)?.map((w) => w.squad.id)).toEqual(["eur", "btc"]);
  });

  it("takes the longest waiting first, and the first rival that fits it", () => {
    const list = [squad("late", "BTC", true, { since: 30 }), squad("same", "ETH", true, { since: 20 }), squad("first", "ETH", true, { since: 10 })];
    expect(nextPair(list, 40, isHouse)?.map((w) => w.squad.id)).toEqual(["first", "late"]);
  });

  it("skips a squad whose members have all gone", () => {
    const a = squad("a", "ETH", true, { seen: 0 });
    const b = squad("b", "BTC", true, { seen: 200_000 });
    expect(nextPair([a, b], 200_000, isHouse)).toBeNull();
    a.seen = 150_000;
    expect(nextPair([a, b], 200_000, isHouse)).not.toBeNull();
  });
});
