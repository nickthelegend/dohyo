import { expect, it } from "vitest";
import scriptAccounts from "../../../deployments/script-accounts.json";
import { houseName, noteHouse, peoplesSquads, scriptedKind } from "../src/lib/demo";

it("a house bot has one name, whichever season registered it", () => {
  // The first season's register says Talos, the next one's and the server say Iwao, for the same account.
  for (const [then, now] of [["Talos", "Iwao"], ["Milon", "Kashi"], ["Atalanta", "Sugi"]]) {
    noteHouse(`G${then}`, then);
    expect(houseName(`G${then}`)).toBe(now);
    noteHouse(`G${then}`, now);
    expect(houseName(`G${then}`)).toBe(now);
    expect(scriptedKind(`G${then}`)).toBe("house");
  }
  expect(houseName("GTOM")).toBeUndefined();
});

it("a squad of our own test account isn't counted as people, also while a bot in it isn't known yet", () => {
  const ours = { founder: Object.keys(scriptAccounts)[0], members: ["GBOTOFANOTHERSERVER"] };
  const theirs = { founder: "CSOMEBODY", members: ["GBOTOFANOTHERSERVER"] };
  expect(peoplesSquads([ours, theirs])).toEqual([theirs]);
});
