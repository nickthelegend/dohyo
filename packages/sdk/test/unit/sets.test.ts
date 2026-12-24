/** Which contract a call goes to, before a change of contracts, after it, and after going back. */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StrKey, hash } from "@stellar/stellar-sdk";
import { DEPLOYED, DEPLOYMENT, SEASON, allSets, contractFor, currentSet, gameAt, nth, roomsFor, seasonFor, setsBetween, type GameSet } from "../../src/index.js";
import { eventFilters } from "../../src/index.js";
import { OUT, deploymentSource } from "../../../../scripts/write-deployment.ts";

const one = DEPLOYED.sets.one;
const contract = (name: string) => StrKey.encodeContract(hash(Buffer.from(name)));
const set = (name: string, first: number): GameSet => ({ clash: contract(`${name} clash`), rooms: contract(`${name} rooms`), royale: contract(`${name} royale`), season: contract(`${name} season`), firstClash: first, firstRoyale: first });
const two = set("two", 1000);
const today = { sets: DEPLOYED.sets, timeline: DEPLOYED.timeline };
const [DAY, WEEK] = [2973 * SEASON + 3 * 86_400, 2973];
/** Uses the second set from a second on, and goes back to the first at another. */
const move = (at: number, back?: number) => {
  DEPLOYED.sets.two = two;
  DEPLOYED.timeline = [{ from: 0, set: "one" }, { from: at, set: "two" }, ...(back ? [{ from: back, set: "one" }] : [])];
};
/** Whatever is deployed today, these begin with the first contracts alone. */
beforeEach(() => void Object.assign(DEPLOYED, { sets: { one }, timeline: [{ from: 0, set: "one" }] }));
afterEach(() => void Object.assign(DEPLOYED, today));

it("the SDK's addresses are what deployments/testnet.json says", () => {
  expect(readFileSync(OUT, "utf8")).toBe(deploymentSource());
});

describe("which contracts a call goes to", () => {
  it("sends whatever is new to today's, and a fight to where its number is from", () => {
    move(DAY);
    expect(currentSet()).toBe(two);
    expect([DEPLOYMENT.clash, DEPLOYMENT.rooms, DEPLOYMENT.royale, DEPLOYMENT.season]).toEqual([two.clash, two.rooms, two.royale, two.season]);
    for (const [id, at] of [[1, one], [83, one], [999, one], [1000, two], [1001n, two]] as const) {
      expect(contractFor("clash", id), `#${id}`).toBe(at.clash);
      expect(contractFor("royale", id), `#${id}`).toBe(at.royale);
    }
    expect(allSets()).toEqual([two, one]);
    // #1000 is the second contract's first royale, not the thousandth.
    expect([1, 17, 1000, 1001n].map((id) => nth("royale", id))).toEqual([1, 17, 1, 2]);
  });

  it("finds a round by its bell, and a week by its last second", () => {
    move(DAY);
    expect([DAY - 300, DAY - 1, DAY, DAY + 300].map(roomsFor)).toEqual([one.rooms, one.rooms, two.rooms, two.rooms]);
    // The week that saw the change is scored whole by the later Season contract, which reads both.
    expect([WEEK - 1, WEEK, WEEK + 1].map(seasonFor)).toEqual([one.season, two.season, two.season]);
    expect(setsBetween(WEEK * SEASON, (WEEK + 1) * SEASON)).toEqual([one, two]);
    expect(setsBetween((WEEK + 1) * SEASON, (WEEK + 2) * SEASON)).toEqual([two]);
  });

  it("goes back with one more line, and still finds what began in between", () => {
    const back = DAY + 86_400;
    move(DAY, back);
    expect(currentSet()).toBe(one);
    expect(DEPLOYMENT.clash).toBe(one.clash);
    expect([84, 1000, 1007].map((id) => contractFor("clash", id))).toEqual([one.clash, two.clash, two.clash]);
    expect([DAY - 300, DAY, back - 300, back].map(roomsFor)).toEqual([one.rooms, two.rooms, two.rooms, one.rooms]);
    expect(seasonFor(WEEK)).toBe(one.season);
    expect(allSets()).toEqual([one, two]);
  });

  it("knows a contract of either set, and nobody else's", () => {
    expect(gameAt(two.clash)).toBeNull();
    move(DAY);
    expect(gameAt(one.rooms)).toEqual({ game: "rooms", set: one });
    expect(gameAt(two.season)).toEqual({ game: "season", set: two });
    expect(gameAt(contract("somebody else"))).toBeNull();
  });

  it("listens to all of them, five to a filter, as many as one takes", () => {
    const ids = () => eventFilters(["clash", "rooms", "royale", "season"], true).map((f) => f.contractIds!);
    expect(ids().map((x) => x.length)).toEqual([5]);
    move(DAY);
    expect(ids().map((x) => x.length)).toEqual([5, 4]);
    expect(new Set(ids().flat())).toEqual(new Set([one, two].flatMap((s) => [s.clash, s.rooms, s.royale, s.season]).concat(DEPLOYED.squads)));
  });
});
