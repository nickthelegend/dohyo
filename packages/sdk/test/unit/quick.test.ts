import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { DEPLOYMENT, QUICK_COINS, QUICK_ERRORS, hasQuick, numberAt, statusOf } from "../../src/index.js";

const rust = readFileSync(new URL("../../../../contracts/quick/src/lib.rs", import.meta.url), "utf8");

test("the quick bout's errors have the contract's numbers", () => {
  const body = /pub enum Error \{([\s\S]*?)\n\}/.exec(rust)![1];
  const codes = [...body.matchAll(/^\s+(\w+) = (\d+),/gm)].map((m) => Number(m[2]));
  expect(codes.length).toBeGreaterThan(5);
  expect(codes).toEqual(Object.keys(QUICK_ERRORS).map(Number));
});

test("a status reads the same however it arrives", () => {
  expect(statusOf({ tag: "NoNumber" })).toBe("NoNumber");
  expect(statusOf("Won")).toBe("Won");
});

test("the number is due when drand publishes the bout's round", () => {
  // Round 1 is quicknet's genesis, and there is one every three seconds.
  expect(numberAt({ draw_round: 1n })).toBe(1_692_803_367);
  expect(numberAt({ draw_round: 5n })).toBe(1_692_803_379);
});

test("a coin stands on the list once", () => {
  expect(new Set(QUICK_COINS).size).toBe(QUICK_COINS.length);
});

test("without a contract on testnet nothing offers a quick bout", () => {
  expect(hasQuick()).toBe(!!DEPLOYMENT.quick);
});
