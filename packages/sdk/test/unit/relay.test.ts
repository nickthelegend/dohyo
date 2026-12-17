import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { credentialAddress, ruleIdsFor } from "../../src/relay.js";

// A real auth entry that Stellar testnet's simulation returned for a squad vault opening clash #5.
const fx = JSON.parse(readFileSync(new URL("../fixtures/squad-open-clash-auth.json", import.meta.url), "utf8"));
const real = xdr.SorobanAuthorizationEntry.fromXDR(fx.auth, "base64");

const invocation = (subs: xdr.SorobanAuthorizedInvocation[] = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: Address.fromString(fx.vault).toScAddress(), functionName: "f", args: [] }),
    ),
    subInvocations: subs,
  });

describe("credentialAddress", () => {
  it("reads the V2 credentials that testnet simulation returns now", () => {
    expect(real.credentials.type).toBe("sorobanCredentialsAddressV2");
    expect(credentialAddress(real)).toBe(fx.vault);
  });
  it("reads v1 address credentials", () => {
    const who = Keypair.random().publicKey();
    const e = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({ address: Address.fromString(who).toScAddress(), nonce: xdr.Int64.fromString("1"), signatureExpirationLedger: 10, signature: xdr.ScVal.scvVoid() }),
      ),
      rootInvocation: invocation(),
    });
    expect(credentialAddress(e)).toBe(who);
  });
  it("returns null for source-account credentials", () => {
    const e = new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: invocation() });
    expect(credentialAddress(e)).toBeNull();
  });
});

describe("ruleIdsFor", () => {
  it("gives one rule id per auth context in the real entry (clash.open + the XLM transfer)", () => {
    expect(ruleIdsFor(real, 0)).toEqual(fx.contextRuleIds);
    expect(ruleIdsFor(real, 0)).toHaveLength(2);
  });
  it("counts nested sub-invocations", () => {
    const e = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: invocation([invocation([invocation()]), invocation()]),
    });
    expect(ruleIdsFor(e, 7)).toEqual([7, 7, 7, 7]);
  });
});
