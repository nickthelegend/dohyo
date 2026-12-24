import { afterEach, describe, it, expect } from "vitest";
import { Address, Keypair, StrKey, xdr, nativeToScVal, hash } from "@stellar/stellar-sdk";
import { DEPLOYED, DEPLOYMENT, TESTNET, WALLET_LIMIT, withName } from "@dohyo/sdk";
import { Allowance, FASTER, Relay, refusal, visitorOf, type RelayResult } from "../src/relay.ts";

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

describe("the quick bout", () => {
  const had = DEPLOYED.quick;
  afterEach(() => void (DEPLOYED.quick = had));
  it("is paid for only on its own contract, and only when there is one", () => {
    const id = randomContract();
    expect(refusal(invoke(id, "open"), [])).toMatch(/does not sponsor calls to/);
    DEPLOYED.quick = id;
    for (const fn of ["open", "join", "take_back", "finish"]) expect(refusal(invoke(id, fn), [])).toBeNull();
    expect(refusal(invoke(randomContract(), "open"), [])).toMatch(/does not sponsor calls to/);
  });
});

describe("a call that somebody else was faster with", () => {
  type Try = { result: RelayResult; resent?: boolean };
  const failed: Try = { result: { success: false, error: "transaction FAILED: abc", code: "ONCHAIN_FAILED", data: { hash: "abc", status: "FAILED" } } };
  const fine: Try = { result: { success: true, data: { hash: "def", status: "SUCCESS" } } };
  const tries = async (...answers: Try[]) => {
    const relay = new Relay(Keypair.random());
    let sent = 0;
    Object.assign(relay, { submit: async () => answers[sent++] });
    return { r: await relay.sponsor(null as never, "1.1.1.1"), sent };
  };
  it("is tried a second time, and after that the player hears that nothing was spent", async () => {
    expect(await tries(failed, fine)).toEqual({ r: fine.result, sent: 2 });
    expect(await tries(failed, failed)).toEqual({ r: { ...failed.result, error: FASTER }, sent: 2 });
  });
  it("isn't said of one that failed for another reason", async () => {
    const dear = { ...failed, resent: true };
    expect(await tries(dear)).toEqual({ r: failed.result, sent: 1 });
    expect(await tries(failed, dear)).toEqual({ r: failed.result, sent: 2 });
  });
});

describe("a name that comes with a call", () => {
  const who = randomContract();
  const haru = { name: "Haru", salt: "00112233445566778899aabbccddeeff" };
  const pay = invoke(TESTNET.xlm, "transfer");
  /** What the relay answers, and the names it passed on, when testnet says this about the call. */
  const send = async (named: unknown, said: RelayResult = { success: true, data: { hash: "abc", status: "SUCCESS" } }) => {
    const relay = new Relay(Keypair.random(), undefined, { now: async () => 0, start: async () => null });
    const told: unknown[] = [];
    let sent = 0;
    relay.named = (...x) => told.push(x);
    Object.assign(relay, { submit: async () => (sent++, { result: said, resent: true }) });
    const auth = [withName(addressAuth(who, pay), who, haru)!.toXDR("base64")];
    return { r: await relay.handle({ func: pay.toXDR("base64"), auth, ...(named === undefined ? {} : { named }) }, "1.1.1.1"), told, sent };
  };
  it("is passed on with the account that signed for it, once the call is through", async () => {
    expect(await send(haru)).toMatchObject({ r: { success: true }, told: [[who, haru, "abc"]], sent: 1 });
    expect(await send(undefined)).toMatchObject({ r: { success: true }, told: [], sent: 1 });
  });
  it("isn't when testnet refused the call, or nobody knows yet: then nobody has checked the signature", async () => {
    expect(await send(haru, { success: false, code: "ONCHAIN_FAILED", data: { hash: "abc", status: "FAILED" } })).toMatchObject({ r: { success: false }, told: [] });
    expect(await send(haru, { success: false, code: "UNCONFIRMED", data: { hash: "abc", status: "UNKNOWN" } })).toMatchObject({ r: { success: false }, told: [] });
  });
  it("is refused before anything is sent when the signature was made for another one", async () => {
    for (const other of [{ ...haru, name: "Emi" }, { ...haru, salt: "ff".repeat(16) }, { name: "Haru" }, "Haru", null])
      expect(await send(other)).toMatchObject({ r: { success: false, code: "INVALID_PARAMS", error: "That isn't the name this was signed for. Nothing was sent." }, told: [], sent: 0 });
  });
});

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

describe("what one visitor may cost the relay", () => {
  it("stops at one wallet and its four top-ups, and gives it back a day later", () => {
    const a = new Allowance();
    expect(a.left("ana")).toBe(WALLET_LIMIT);
    a.add("ana", WALLET_LIMIT - 5n, 1_000);
    a.add("ana", 5n, 2_000);
    expect(a.left("ana", 3_000)).toBe(0n);
    expect(a.left("bo", 3_000)).toBe(WALLET_LIMIT);
    expect(a.left("ana", 1_000 + 86_400_000)).toBe(WALLET_LIMIT - 5n);
    expect(a.left("ana", 2_000 + 86_400_000)).toBe(WALLET_LIMIT);
  });

  it("counts a visitor by address, however it is written, and an IPv6 one by its whole network", () => {
    expect(visitorOf("203.0.113.7")).toBe("203.0.113.7");
    expect(visitorOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(visitorOf("2001:db8:0:12::1")).toBe(visitorOf("2001:0db8:0000:0012:ffff:1:2:3"));
    expect(visitorOf("2001:db8:0:12::1")).not.toBe(visitorOf("2001:db8:0:13::1"));
    expect(visitorOf("::1")).toBe("0:0:0:0");
  });
});
