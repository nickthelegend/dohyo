import { expect, it } from "vitest";
import { TESTNET } from "@dohyo/sdk";
import { connectionError, OFFLINE } from "../src/lib/connection";

it("distinguishes a failed read from a missing player", () => {
  expect(connectionError("Account not found: player", true)).toBe(OFFLINE);
  expect(connectionError(`Account not found: ${TESTNET.readAccount}`, false)).toMatch(/No connection/);
  expect(connectionError("Account not found: player", false)).toBeNull();
  expect(connectionError("Failed to fetch", false)).toMatch(/Check activity/);
});
