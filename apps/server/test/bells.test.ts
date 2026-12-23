/** The four-minute rule at the relay. The calls are real ones, made here; the time and the fights' starts are given. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Address, Keypair, StrKey, hash, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { DEPLOYED, DEPLOYMENT, JOIN_LEAD, SEASON, TESTNET, type GameSet } from "@dohyo/sdk";
import { ANSWER, entryOf, outdated, tooClose } from "../src/bells.ts";
import { Relay, refusal } from "../src/relay.ts";

/** After the last change of contracts: a round before it belongs to the earlier ones, and the relay refuses today's for it. */
const BELL = Math.max(1_798_000_200, DEPLOYED.timeline.at(-1)!.from + 3_600);
const me = StrKey.encodeContract(hash(Buffer.from("a player")));
const addr = (a: string) => new Address(a).toScVal();
const num = (n: number | bigint, type: "u32" | "u64" | "i128") => nativeToScVal(n, { type });
const call = (contract: string, fn: string, args: xdr.ScVal[]) => xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: fn, args }));
const none = xdr.ScVal.scvVoid();
const friend = StrKey.encodeContract(hash(Buffer.from("a friend")));
const talos = Keypair.random().publicKey();
const open = (invited: xdr.ScVal) => call(DEPLOYMENT.clash, "open", [addr(me), none, none, num(20_000_000n, "i128"), num(BELL, "u64"), num(1, "u32"), invited]);

const ENTRIES = {
  "opening a fight for a friend": open(addr(friend)),
  "joining a fight": call(DEPLOYMENT.clash, "join", [num(83, "u64"), addr(me), none]),
  "betting on a round": call(DEPLOYMENT.rooms, "bet", [addr(me), num(1, "u32"), num(BELL, "u64"), xdr.ScVal.scvBool(true), num(10_000_000n, "i128")]),
  "hosting a royale": call(DEPLOYMENT.royale, "create", [addr(me), num(10_000_000n, "i128"), num(BELL, "u64"), num(4, "u32"), none, none]),
  "picking in a royale": call(DEPLOYMENT.royale, "join", [num(7, "u64"), addr(me), num(2, "u32")]),
};
/** Nothing can be sent from here: whatever gets past the rule ends at a server that isn't there. */
const nowhere = () => new rpc.Server("http://127.0.0.1:9", { allowHttp: true });
const ask = (func: xdr.HostFunction, now: () => number, start: (kind: string, id: bigint) => Promise<number | null> = async () => BELL) =>
  new Relay(Keypair.random(), nowhere(), { now: async () => now(), start }, (a) => a === talos).handle({ func: func.toXDR("base64"), auth: [] }, "ip");

describe("the relay keeps everybody out four minutes before a bell", () => {
  for (const [what, func] of Object.entries(ENTRIES))
    it(`${what}: 241 and 240 seconds before are in time, 239 are not`, async () => {
      for (const left of [241, JOIN_LEAD]) expect((await ask(func, () => BELL - left)).code, `${left} s`).not.toBe("BELL_TOO_CLOSE");
      for (const left of [239, 60, 0, -300]) expect(await ask(func, () => BELL - left), `${left} s`).toMatchObject({ success: false, code: "BELL_TOO_CLOSE", error: expect.stringContaining("four minutes before") });
    });

  it("opens no fight against a bot that the bot couldn't answer: 261 and 260 seconds are in time, 259 are not", async () => {
    for (const func of [open(addr(talos)), open(none)]) {
      for (const left of [JOIN_LEAD + ANSWER + 1, JOIN_LEAD + ANSWER]) expect((await ask(func, () => BELL - left)).code, `${left} s`).not.toBe("BELL_TOO_CLOSE");
      for (const left of [259, 241, 240]) expect(await ask(func, () => BELL - left), `${left} s`).toMatchObject({ code: "BELL_TOO_CLOSE", error: expect.stringContaining("a bot couldn't answer") });
      expect(await ask(func, () => BELL - 239)).toMatchObject({ code: "BELL_TOO_CLOSE", error: expect.stringContaining("four minutes before") });
    }
  });

  it("reads a fight's bell from the chain, by its number", async () => {
    const asked: unknown[] = [];
    const start = async (kind: string, id: bigint) => (asked.push([kind, id]), BELL);
    for (const func of Object.values(ENTRIES)) await ask(func, () => BELL - 239, start);
    expect(asked).toEqual([["clash", 83n], ["royale", 7n]]);
  });

  it("looks again when the call's turn comes, not only when it arrives", async () => {
    let looked = 0;
    // In time when it arrives, too late once it has waited behind another call.
    expect(await ask(ENTRIES["betting on a round"], () => BELL - (looked++ ? 239 : 240))).toMatchObject({ code: "BELL_TOO_CLOSE" });
    expect(looked).toBe(2);
  });

  it("sends nothing when the bell can't be checked, and leaves a fight that isn't there to the contract", async () => {
    const down = await ask(ENTRIES["joining a fight"], () => BELL, () => Promise.reject(new Error("fetch failed")));
    expect(down).toMatchObject({ success: false, error: expect.stringContaining("Nothing was sent") });
    expect((await ask(ENTRIES["joining a fight"], () => BELL, async () => null)).code).not.toBe("BELL_TOO_CLOSE");
    const broken = call(DEPLOYMENT.rooms, "bet", [addr(me)]);
    expect(await ask(broken, () => BELL)).toMatchObject({ success: false, code: "INVALID_PARAMS" });
  });

  it("starts no fight that would only tie, and doesn't guess when that can't be checked", async () => {
    const relay = (still: Relay["still"]) => Object.assign(new Relay(Keypair.random(), nowhere(), { now: async () => BELL - 600, start: async () => BELL }), { still });
    const send = (r: Relay) => r.handle({ func: ENTRIES["betting on a round"].toXDR("base64"), auth: [] }, "ip");
    const counted: string[] = [];
    const refused = Object.assign(relay(async () => "Gold hardly moves today."), { plays: () => (counted.push("a fight"), null) });
    expect(await send(refused)).toEqual({ success: false, code: "HARDLY_MOVES", error: "Gold hardly moves today." });
    expect(counted).toEqual([]); // nor does it count towards a player's limits
    expect(await send(relay(() => Promise.reject(new Error("fetch failed"))))).toMatchObject({ success: false, error: expect.stringContaining("couldn't be checked. Nothing was sent.") });
    expect((await send(relay(async () => null))).code).not.toBe("HARDLY_MOVES");
  });

  it("never holds up settling, cancelling, withdrawing or paying", async () => {
    const free = [
      call(DEPLOYMENT.clash, "cancel", [num(83, "u64")]), call(DEPLOYMENT.clash, "settle", [num(83, "u64")]),
      call(DEPLOYMENT.rooms, "withdraw", [addr(me), num(1n, "i128")]), call(DEPLOYMENT.rooms, "deposit", [addr(me), num(1n, "i128")]), call(DEPLOYMENT.rooms, "settle", [num(1, "u32"), num(BELL, "u64")]),
      call(DEPLOYMENT.royale, "cancel", [num(7, "u64")]), call(DEPLOYMENT.royale, "start", [num(7, "u64"), none]), call(DEPLOYMENT.royale, "advance", [num(7, "u64")]),
      call(TESTNET.xlm, "transfer", [addr(me), addr(me), num(1n, "i128")]),
    ];
    for (const func of free) expect(entryOf(func)).toBeNull();
    expect((await ask(free[0], () => BELL - 1, () => Promise.reject(new Error("not asked")))).code).not.toBe("BELL_TOO_CLOSE");
  });

  it("can't be reached around through the account's own execute", () => {
    const inside = call(me, "execute", [addr(DEPLOYMENT.clash), xdr.ScVal.scvSymbol("join"), xdr.ScVal.scvVec([num(83, "u64"), addr(me), none])]);
    if (inside.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
    const signed = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: Address.fromString(me).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: none })),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(inside.invokeContract), subInvocations: [] }),
    });
    expect(refusal(inside, [signed])).toBe("relay sponsors only an account's own keys and rules here");
  });

  it("is over for good after the bell", () => expect([240, 239, -1].map((left) => !!tooClose({ bell: BELL }, BELL - left))).toEqual([false, true, true]));
});

describe("the relay after a change of contracts", () => {
  const one = DEPLOYED.sets.one;
  const contract = (name: string) => StrKey.encodeContract(hash(Buffer.from(`two ${name}`)));
  const two: GameSet = { clash: contract("clash"), rooms: contract("rooms"), royale: contract("royale"), season: contract("season"), firstClash: 1000, firstRoyale: 1000 };
  const today = { sets: DEPLOYED.sets, timeline: DEPLOYED.timeline };
  const week = Math.floor(BELL / SEASON);
  beforeEach(() => void Object.assign(DEPLOYED, { sets: { one, two }, timeline: [{ from: 0, set: "one" }, { from: BELL, set: "two" }] }));
  afterEach(() => void Object.assign(DEPLOYED, today));
  const bet = (s: GameSet, bell: number) => call(s.rooms, "bet", [addr(me), num(1, "u32"), num(bell, "u64"), xdr.ScVal.scvBool(true), num(10_000_000n, "i128")]);
  const begin = (s: GameSet) => ({
    fight: call(s.clash, "open", [addr(me), none, none, num(20_000_000n, "i128"), num(BELL, "u64"), num(1, "u32"), addr(friend)]),
    royale: call(s.royale, "create", [addr(me), num(10_000_000n, "i128"), num(BELL, "u64"), num(4, "u32"), none, none]),
    room: call(s.rooms, "create_room", [addr(me)]),
    deposit: call(s.rooms, "deposit", [addr(me), num(1n, "i128")]),
  });

  it("starts nothing on the earlier ones any more, and says to reload", async () => {
    for (const [what, func] of Object.entries(begin(one))) {
      expect(await ask(func, () => BELL - 1_000), what).toMatchObject({ success: false, code: "OLD_CONTRACT", error: expect.stringContaining("Reload it") });
    }
    for (const [what, func] of Object.entries(begin(two))) expect((await ask(func, () => BELL - 1_000)).code, what).not.toBe("OLD_CONTRACT");
  });

  it("takes a bet where its round is, on either side of the change", () => {
    expect([bet(one, BELL - 300), bet(one, BELL), bet(two, BELL - 300), bet(two, BELL)].map(outdated)).toEqual([false, true, true, false]);
  });

  it("takes a season's sponsor where its pot is", () => {
    const sponsor = (s: GameSet, season: number) => call(s.season, "sponsor", [addr(me), num(season, "u64"), num(1n, "i128")]);
    expect([sponsor(one, week - 1), sponsor(one, week), sponsor(two, week)].map(outdated)).toEqual([false, true, false]);
  });

  it("still lets everybody join, settle, call off and take their XLM out there", async () => {
    const still = {
      join: call(one.clash, "join", [num(83, "u64"), addr(me), none]),
      pick: call(one.royale, "join", [num(7, "u64"), addr(me), num(2, "u32")]),
      settle: call(one.clash, "settle", [num(83, "u64")]),
      cancel: call(one.clash, "cancel", [num(83, "u64")]),
      withdraw: call(one.rooms, "withdraw", [addr(me), num(1n, "i128")]),
    };
    for (const [what, func] of Object.entries(still)) {
      const got = await ask(func, () => BELL - 1_000);
      // Past every rule, up to the server that isn't there.
      expect(["OLD_CONTRACT", "BELL_TOO_CLOSE", "FORBIDDEN_TARGET"], what).not.toContain(got.code);
      expect(outdated(func), what).toBe(false);
    }
    expect((await ask(still.join, () => BELL - 239)).code).toBe("BELL_TOO_CLOSE");
  });

  it("refuses a broken call in words", async () => {
    expect(await ask(call(one.rooms, "bet", [addr(me)]), () => BELL)).toMatchObject({ success: false, code: "INVALID_PARAMS" });
  });
});
