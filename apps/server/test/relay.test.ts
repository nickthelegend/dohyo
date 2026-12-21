import { describe, it, expect } from "vitest";
import { Address, Keypair, StrKey, xdr, nativeToScVal, hash } from "@stellar/stellar-sdk";
import { DEPLOYMENT, TESTNET } from "@agon/sdk";
import { refusal } from "../src/relay.ts";

const invoke = (contract: string, fn = "bet") =>
  xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: fn, args: [] }),
  );

const create = (wasmHashHex: string) =>
  xdr.HostFunction.hostFunctionTypeCreateContractV2(
    new xdr.CreateContractArgsV2({
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: Address.fromString(Keypair.random().publicKey()).toScAddress(), salt: Buffer.alloc(32, 7) }),
      ),
      executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(wasmHashHex, "hex")),
      constructorArgs: [nativeToScVal(1, { type: "u32" })],
    }),
  );

const addressAuth = (who: string, fn: xdr.HostFunction) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: Address.fromString(who).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: xdr.ScVal.scvVoid() }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        (fn as unknown as { invokeContract: xdr.InvokeContractArgs }).invokeContract,
      ),
      subInvocations: [],
    }),
  });

const randomContract = () => StrKey.encodeContract(hash(Buffer.from(Keypair.random().publicKey())));

describe("relay allowlist", () => {
  it("sponsors calls to every Agon contract and the XLM SAC", () => {
    for (const c of [DEPLOYMENT.clash, DEPLOYMENT.rooms, DEPLOYMENT.royale, DEPLOYMENT.season, DEPLOYMENT.squads, TESTNET.xlm]) expect(refusal(invoke(c!), [])).toBeNull();
  });

  it("refuses calls to any other contract", () => {
    const other = randomContract();
    expect(refusal(invoke(other), [])).toMatch(/does not sponsor calls to/);
  });

  it("sponsors a smart account calling itself (adding a session-key rule)", () => {
    const account = randomContract();
    const fn = invoke(account, "add_context_rule");
    expect(refusal(fn, [addressAuth(account, fn)])).toBeNull();
  });

  it("refuses a contract call authorised by a different account", () => {
    const target = randomContract();
    const fn = invoke(target, "transfer");
    expect(refusal(fn, [addressAuth(randomContract(), fn)])).toMatch(/does not sponsor/);
  });

  it("deploys only the OpenZeppelin smart-account wasm", () => {
    expect(refusal(create(TESTNET.oz.accountWasmHash), [])).toBeNull();
    expect(refusal(create("ab".repeat(32)), [])).toMatch(/only deploys the OZ smart account wasm/);
  });

  it("refuses wasm uploads", () => {
    const up = xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.from([0, 97, 115, 109]));
    expect(refusal(up, [])).toMatch(/does not sponsor hostFunctionTypeUploadContractWasm/);
  });
});
