import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { checkSigned, houseSign, signatures } from "../src/squads.ts";
import type { Proposal } from "../src/store.ts";

// A real vault entry from testnet (a squad opening clash #5) that two members had signed.
const fx = JSON.parse(readFileSync(new URL("../../../packages/sdk/test/fixtures/squad-open-clash-auth.json", import.meta.url), "utf8"));
const twoSigned: string = fx.auth;
fx.auth = (() => {
  const e = xdr.SorobanAuthorizationEntry.fromXDR(twoSigned, "base64");
  (e.credentials as unknown as { addressV2: { signature: xdr.ScVal } }).addressV2.signature = xdr.ScVal.scvVoid();
  return e.toXDR("base64");
})();
const expiration = (xdr.SorobanAuthorizationEntry.fromXDR(fx.auth, "base64").credentials as unknown as { addressV2: { signatureExpirationLedger: number } })
  .addressV2.signatureExpirationLedger;
const proposal = (auth = fx.auth) => ({ auth, contextRuleIds: fx.contextRuleIds, expiration }) as Proposal;
const count = (auth: string) => signatures(xdr.SorobanAuthorizationEntry.fromXDR(auth, "base64")).size;

describe("collecting a vault's signatures", () => {
  it("reads the two member signatures in the entry testnet accepted", () => {
    expect(count(twoSigned)).toBe(2);
    expect(count(fx.auth)).toBe(0);
  });
  it("counts each new signer and keeps the ones before it", async () => {
    const one = await houseSign(proposal(), Keypair.random());
    expect(checkSigned(fx.auth, one)).toBe(1);
    const two = await houseSign(proposal(one), Keypair.random());
    expect(checkSigned(one, two)).toBe(2);
    expect(count(two)).toBe(2);
  });
  it("refuses an entry that drops or replaces a collected signature", async () => {
    const mine = await houseSign(proposal(), Keypair.random());
    const other = await houseSign(proposal(), Keypair.random());
    expect(() => checkSigned(mine, fx.auth)).toThrow(/drop a signature/);
    expect(() => checkSigned(mine, other)).toThrow(/drop a signature/);
  });
  it("refuses the same signature twice, so one member can't reach the threshold alone", async () => {
    const one = await houseSign(proposal(), Keypair.random());
    expect(() => checkSigned(one, one)).toThrow(/no new signature/);
  });
  it("refuses a signature for a different call", async () => {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(fx.auth, "base64");
    const c = e.credentials as unknown as { addressV2: { nonce: bigint } };
    const bytes = Buffer.from(fx.auth, "base64");
    // The nonce sits right after the credential type and the 36-byte contract address.
    bytes[4 + 4 + 32 + 7] ^= 1;
    const changed = xdr.SorobanAuthorizationEntry.fromXDR(bytes.toString("base64"), "base64");
    expect(String((changed.credentials as unknown as { addressV2: { nonce: bigint } }).addressV2.nonce)).not.toBe(String(c.addressV2.nonce));
    const signed = await houseSign(proposal(bytes.toString("base64")), Keypair.random());
    expect(() => checkSigned(fx.auth, signed)).toThrow(/different call/);
  });
});
