import { readFileSync } from "node:fs";
import { afterEach, describe, it, expect, vi } from "vitest";
import { Address, Keypair, StrKey, xdr, nativeToScVal, hash } from "@stellar/stellar-sdk";
import { DEPLOYED, DEPLOYMENT, TESTNET, WALLET_LIMIT, type Named } from "@dohyo/sdk";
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

describe.each(["quick", "live"] as const)("the %s bout", (which) => {
  const had = DEPLOYED[which];
  afterEach(() => void (DEPLOYED[which] = had));
  it("is paid for only on its own contract, and only when there is one", () => {
    const id = randomContract();
    expect(refusal(invoke(id, "open"), [])).toMatch(/does not sponsor calls to/);
    DEPLOYED[which] = id;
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
  // A real transaction on testnet: `signer` sends 1 test XLM, and beside their entry lies one for `other` that nobody signed.
  const real = JSON.parse(readFileSync(new URL("../../../packages/sdk/test/fixtures/extra-entry.json", import.meta.url), "utf8")) as Record<"signer" | "other" | "func" | "meta", string> & Record<"haru" | "taken", Named> & { auth: string[] };
  const { signer, haru, taken } = real;
  const changes = xdr.TransactionMeta.fromXDR(real.meta, "base64");
  /** What the relay answers, and the names it passed on, when testnet says this about the call. */
  const send = async (named: unknown, said: RelayResult = { success: true, data: { hash: "abc", status: "SUCCESS" } }, meta: xdr.TransactionMeta | undefined = changes) => {
    const relay = new Relay(Keypair.random(), undefined, { now: async () => 0, start: async () => null });
    const told: unknown[] = [];
    let sent = 0;
    relay.named = (...x) => told.push(x);
    const submit = async (_op: unknown, _visitor: unknown, _entry: unknown, changed?: (m: xdr.TransactionMeta) => void) => {
      sent++;
      if (said.success) changed?.(meta as xdr.TransactionMeta);
      return { result: said, resent: true };
    };
    Object.assign(relay, { submit });
    return { r: await relay.handle({ func: real.func, auth: real.auth, ...(named === undefined ? {} : { named }) }, "1.1.1.1"), told, sent };
  };
  afterEach(() => void vi.restoreAllMocks());

  it("is passed on with the account that signed for it, once the call is through", async () => {
    expect(await send(haru)).toMatchObject({ r: { success: true }, told: [[signer, haru, "abc"]], sent: 1 });
    expect(await send(undefined)).toMatchObject({ r: { success: true }, told: [], sent: 1 });
  });
  it("isn't when the entry was only laid beside the call: testnet didn't look at it, and the call is through all the same", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await send(taken)).toEqual({ r: { success: true, data: { hash: "abc", status: "SUCCESS" } }, told: [], sent: 1 });
    expect(log).not.toHaveBeenCalled();
  });
  it("isn't when what the call changed can't be read, and the log says so", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await send(haru, undefined, xdr.TransactionMeta.operations([]))).toMatchObject({ r: { success: true }, told: [], sent: 1 });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/no name kept for G\w+: abc went through, but .*can't be read/));
  });
  it("isn't when testnet refused the call, or nobody knows yet", async () => {
    expect(await send(haru, { success: false, code: "ONCHAIN_FAILED", data: { hash: "abc", status: "FAILED" } })).toMatchObject({ r: { success: false }, told: [] });
    expect(await send(haru, { success: false, code: "UNCONFIRMED", data: { hash: "abc", status: "UNKNOWN" } })).toMatchObject({ r: { success: false }, told: [] });
  });
  it("is refused before anything is sent when no entry was made for it", async () => {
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

// The Live bout, and the first quick bout for older copies of the SDK.
describe.each(["live", "quick"] as const)("a test key and the %s bout", (which) => {
  const ours = DEPLOYMENT[which]!;
  const player = Keypair.random().publicKey();
  const ip = visitorOf("2001:db8:0:11::12");
  const call = (fn = "open", to = ours, who = player, stake = 20_000_000n) => {
    const args = [Address.fromString(who).toScVal()];
    if (fn === "open") args.push(xdr.ScVal.scvSymbol("XLM"), nativeToScVal(stake, { type: "i128" }));
    const func = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(to).toScAddress(), functionName: fn, args,
    }));
    return { func: func.toXDR("base64"), auth: [addressAuth(who, func).toXDR("base64")] };
  };
  // Stop at the submission boundary. These are admission tests, signatures are checked in scripts/live-bout.ts.
  function setup() {
    const relay = new Relay(Keypair.random());
    const submit = vi.spyOn(relay, "sponsor").mockResolvedValue({ success: true });
    return { relay, submit };
  }
  it("refuses even normally sponsored targets, other functions, unrelated credentials and non-menu stakes", async () => {
    const { relay, submit } = setup();
    for (const body of [call("transfer", TESTNET.xlm), call("open", DEPLOYMENT.clash), call("finish"), call("join"),
      call("open", ours, relay.kp.publicKey()), call("open", ours, player, 60_000_000n),
      { ...call(), auth: [] }, { ...call(), auth: call("take_back").auth }]) {
      expect(await relay.handle(body, ip, true)).toMatchObject({ success: false, code: "UNAUTHORIZED" });
    }
    expect(submit).not.toHaveBeenCalled();
  });
  it("shares thirty openings per rolling day per /64 across both routes and leaves take-back available", async () => {
    const { relay, submit } = setup();
    const time = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      for (let i = 0; i < 30; ++i) expect((await relay.handle(call(), ip, true)).success).toBe(true);
      const same = visitorOf("2001:db8:0:11::99");
      time.mockReturnValue(86_400_999);
      for (const guest of [true, false]) expect((await relay.handle(call(), same, guest)).code).toBe("VISITOR_LIMIT");
      expect((await relay.handle(call("take_back"), ip, true)).success).toBe(true);
      expect((await relay.handle(call(), "192.0.2.1", true)).success).toBe(true);
      time.mockReturnValue(86_401_000);
      expect((await relay.handle(call(), same, true)).success).toBe(true);
      expect(submit).toHaveBeenCalledTimes(33);
    } finally {
      time.mockRestore();
    }
  });
  it("honours both rate buckets, the fee allowance and play limits before submission", async () => {
    const { relay, submit } = setup();
    for (const kind of ["account", "send"]) {
      relay.often = (what) => what === kind ? "Too many calls." : null;
      expect((await relay.handle(call(), ip, true)).code).toBe("SLOW_DOWN");
    }
    relay.often = undefined;
    relay.plays = () => ({ no: "Taking a break." });
    expect((await relay.handle(call(), ip, true)).code).toBe("PLAY_LIMIT");
    relay.allowance.add(ip, WALLET_LIMIT);
    expect((await relay.handle(call(), ip, true)).code).toBe("VISITOR_LIMIT");
    expect(submit).not.toHaveBeenCalled();
  });
  it("sends nothing when there is no live price, before that costs the visitor anything", async () => {
    const { relay, submit } = setup();
    relay.noPrices = () => "Live prices are down.";
    for (let i = 0; i < 40; i++) expect(await relay.handle(call(), ip, i % 2 > 0)).toMatchObject({ code: "NO_PRICES", error: "Live prices are down." });
    relay.noPrices = undefined;
    expect((await relay.handle(call(), ip, true)).success).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
