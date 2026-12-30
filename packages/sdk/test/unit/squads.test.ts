import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { cursorLedger, inviteMessage, squadBot } from "../../src/index.js";

const who = "GCHMOAP5XFJUMN5YWDLAOHIWPMBYWPYDAZWRJJIFCD2IFGC7AH6FSE77";
const REG = "CBRMIAGFZVNCCYSUWPXVCVNPQZ64Z5CJBC7FB7GGSMDCS64AJKXRY6M2";
const OTHER = "CDQBEGKNXTEDDSCWWHB3CYVHQLI6QMNFBCJX5FPCSOFUOTBGWSBSZUAP";

test("an invite pass is good for one squad, one member and one registry", () => {
  const seed = new Uint8Array(32).fill(7);
  const key = ed25519.getPublicKey(seed);
  const pass = ed25519.sign(inviteMessage(4n, who, REG), seed);
  expect(ed25519.verify(pass, inviteMessage(4n, who, REG), key)).toBe(true);
  expect(ed25519.verify(pass, inviteMessage(5n, who, REG), key)).toBe(false);
  expect(ed25519.verify(pass, inviteMessage(4n, Keypair.random().publicKey(), REG), key)).toBe(false);
  expect(ed25519.verify(pass, inviteMessage(4n, who, OTHER), key)).toBe(false);
});

test("an event cursor names its ledger, so a quiet stretch isn't mistaken for the end", () => {
  const ledger = 6_374_544;
  expect(cursorLedger(`${(BigInt(ledger) << 32n) + 4096n}-0000000001`)).toBe(ledger);
});

test("each squad gets a stable choice of house bot and leaves the rival free", () => {
  const bots = ["Iwao", "Kashi", "Sugi"];
  expect([2n, 3n, 2n].map((id) => squadBot(id, bots))).toEqual(["Kashi", "Sugi", "Kashi"]);
  expect(() => squadBot(3n, bots.slice(0, 2))).toThrow("unavailable");
});
