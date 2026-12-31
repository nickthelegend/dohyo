/**
 * Attacks on a squad's votes. The keys and signatures are real ones, made here; what testnet would answer about the
 * squad is given. test/testnet/main.test.ts asks testnet itself.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners, type AuthDigestSigner } from "smart-account-kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEPLOYED, DEPLOYMENT, TESTNET, accountDigest, signedDigest } from "@dohyo/sdk";
import { Inbox, type InboxSetup } from "../src/inbox.ts";
import { addedSignature, botFollows, seatKey, signWithKey, signatures, voteKind, type VaultSquad } from "../src/squads.ts";
import { Store, type Proposal, type Vote } from "../src/store.ts";
import { ScriptPasskey } from "./testnet/script-account.ts";

// Squad 1's vault opening clash 5 on testnet, as two of its members signed it.
const real = JSON.parse(readFileSync(new URL("../../../packages/sdk/test/fixtures/squad-open-clash-auth.json", import.meta.url), "utf8")) as { vault: string; auth: string; contextRuleIds: number[] };
const parse = (a: string) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
const VAULT = real.vault;
const [ADA, BO, CY] = ["CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6", "CCPATVMMCOAPZSVIHQDX2RDUKB7EAO6HMWAQLV5YN77NNKSHXETS7XNO", "CBPQCD7UUDBY2HRQND4GQOADDVDCRAMQNULLTZKQ6VMQPTANKAJHLN3C"];
const MALLORY = Keypair.random().publicKey();
const code = (c: string) => expect.objectContaining({ code: c });

const root = (e: xdr.SorobanAuthorizationEntry) => {
  const f = e.rootInvocation.function;
  if (f.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("not a call");
  return xdr.HostFunction.hostFunctionTypeInvokeContract(f.contractFn).toXDR("base64");
};
const args = (contract: string, fn: string, a: xdr.ScVal[]) => new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: fn, args: a });
const inv = (c: xdr.InvokeContractArgs, under: xdr.SorobanAuthorizedInvocation[] = []) => new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(c), subInvocations: under });
const by = (who: string, i: xdr.SorobanAuthorizedInvocation, nonce = 1n) =>
  new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: Address.fromString(who).toScAddress(), nonce, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })), rootInvocation: i });
const at = (a: string) => new Address(a).toScVal();
const xlm = (n: number) => nativeToScVal(BigInt(n) * 10_000_000n, { type: "i128" });
const transfer = (to: string, n: number, from = VAULT) => args(TESTNET.xlm, "transfer", [at(from), at(to), xlm(n)]);
const vote = (e: xdr.SorobanAuthorizationEntry): Vote => ({ auth: e.toXDR("base64"), func: root(e) });
const FIGHT = vote(parse(real.auth));
const PAYMENT = vote(by(VAULT, inv(transfer(CY, 5))));

const keys = { ada: new ScriptPasskey(), bo: new ScriptPasskey(), cy: new ScriptPasskey(), bot: Keypair.random(), bot2: Keypair.random(), stranger: new ScriptPasskey() };
const seat = (p: ScriptPasskey) => seatKey(Buffer.concat([p.publicKey, p.credential]));
const PEOPLE: [string, string][] = [[ADA, seat(keys.ada)], [BO, seat(keys.bo)], [CY, seat(keys.cy)]];
const BOT: [string, string] = [keys.bot.publicKey(), seatKey(keys.bot.rawPublicKey())];
const BOT2: [string, string] = [keys.bot2.publicKey(), seatKey(keys.bot2.rawPublicKey())];
const squad = (...m: [string, string][]): VaultSquad => ({ id: "1", name: "Iron Lotus", vault: VAULT, members: m.map(([a]) => a), keys: new Map(m.map(([a, k]) => [k, a])) });

type Signable = Pick<Proposal, "auth" | "contextRuleIds" | "expiration">;
const put = (v: Signable, signer: AuthDigestSigner, over: Partial<Signable> = {}) =>
  signAuthEntryWithSigners(over.auth ?? v.auth, [signer], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: over.contextRuleIds ?? v.contextRuleIds, expiration: over.expiration ?? v.expiration });
const passkey = (v: Signable, p: ScriptPasskey, over?: Partial<Signable>) => put(v, p.at("http://localhost:5190"), over);
/** A well-made signature entry with rubbish where the signature goes. */
const rubbish = (v: Signable, p: ScriptPasskey) => put(v, { signer: p.at("http://localhost:5190").signer, signAuthDigest: () => Buffer.alloc(64, 1) });

/** The recorded fight is on the first contracts, so whatever is deployed today, these are the ones in use here. */
const today = { sets: DEPLOYED.sets, timeline: DEPLOYED.timeline };
beforeEach(() => void Object.assign(DEPLOYED, { sets: { one: today.sets.one }, timeline: [{ from: 0, set: "one" }] }));
afterEach(() => void Object.assign(DEPLOYED, today));

let of: VaultSquad;
let held: bigint;
let sent: { func: string; auth: string[] }[];
let store: Store;
let inbox: Inbox;
const open = (over: Partial<InboxSetup> = {}) =>
  new Inbox({
    store,
    squad: async (id) => (id === "1" ? of : null),
    accepts: async (vault, signer) => vault === VAULT && of.keys.has(signer),
    ledger: async () => 1_000,
    deadline: async () => undefined, // historical fixture, independently tested below
    balance: async () => held,
    still: async () => null,
    describe: () => "what the call does",
    relay: async (c) => (sent.push(c), { success: true, data: { hash: "tx", status: "SUCCESS" } }),
    isHouse: (a) => a === BOT[0] || a === BOT2[0],
    bot: (m) => (m.includes(BOT[0]) ? { address: BOT[0], kp: keys.bot } : undefined),
    over: () => undefined,
    ...over,
  });
beforeEach(() => {
  of = squad(...PEOPLE);
  held = 1_000_000_000n; // 100 XLM, so 10 a day
  sent = [];
  store = new Store(join(mkdtempSync(join(tmpdir(), "agon-votes-")), "agon.json"));
  inbox = open();
});
const untouched = (v: Proposal) => expect(inbox.get("1", v.id)).toMatchObject({ status: "collecting", signers: [] });

describe("a squad's vote under attack", () => {
  it("retires the historical opening vote before taking a signature, leaving payments open", async () => {
    const live = open({ deadline: undefined });
    const fight = await live.propose("1", ADA, FIGHT);
    expect(fight.status).toBe("failed");
    // Also cover an outstanding proposal saved before the server knew deadlines.
    Object.assign(fight, { status: "collecting", deadline: undefined, error: undefined });
    await expect(live.sign("1", fight.id, ADA, "", "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    expect(fight).toMatchObject({ status: "failed", error: "Vote expired", signers: [] });
    const payment = await live.propose("1", ADA, PAYMENT);
    expect(await live.review(payment)).toMatchObject({ status: "collecting" });
  });

  it("can't be started by a stranger, or for a call this app doesn't make", async () => {
    await expect(inbox.propose("1", MALLORY, PAYMENT)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(inbox.propose("2", ADA, PAYMENT)).rejects.toEqual(code("NOT_FOUND"));
    const stake = inv(transfer(DEPLOYMENT.clash!, 2));
    const fight = (creator: string) => args(DEPLOYMENT.clash!, "open", [at(creator), xdr.ScVal.scvVoid(), xdr.ScVal.scvVoid(), xlm(2)]);
    const odd: [string, Partial<Vote>][] = [
      ["another key for the vault", vote(by(VAULT, inv(args(VAULT, "add_signer", [xdr.ScVal.scvU32(0), xdr.ScVal.scvVoid()]))))],
      ["another contract", vote(by(VAULT, inv(args(CY, "open", [at(VAULT)]))))],
      ["XLM that isn't the vault's", vote(by(VAULT, inv(transfer(CY, 5, ADA))))],
      ["a transfer with a non-address recipient", vote(by(VAULT, inv(args(TESTNET.xlm, "transfer", [at(VAULT), xdr.ScVal.scvString(ADA), xlm(5)]))))],
      ["a transfer for a negative amount", vote(by(VAULT, inv(transfer(ADA, -1))))],
      ["a call by another account", vote(by(BO, inv(transfer(CY, 5, BO))))],
      ["a fight for somebody else", vote(by(VAULT, inv(fight(CY), [stake])))],
      ["a fight that pays somebody on the side", vote(by(VAULT, inv(fight(VAULT), [stake, inv(transfer(CY, 50))])))],
      ["a fight whose stake goes elsewhere", vote(by(VAULT, inv(fight(VAULT), [inv(transfer(CY, 2))])))],
      ["one call shown and another sent", { ...PAYMENT, func: vote(by(VAULT, inv(transfer(CY, 5_000)))).func }],
      ["somebody else's signature with it", { ...PAYMENT, otherAuth: [FIGHT.auth] }],
      ["nothing", {}],
    ];
    for (const [what, v] of odd) await expect(inbox.propose("1", ADA, v), what).rejects.toEqual(code("BAD_INPUT"));
    expect(inbox.list("1")).toEqual([]);
  });

  it("isn't about a fight that would only tie, and a payment is never asked about", async () => {
    const still = async () => "Gold hardly moves today.";
    await expect(open({ still }).propose("1", ADA, FIGHT)).rejects.toMatchObject({ code: "BAD_INPUT", message: "Gold hardly moves today." });
    await expect(open({ still: () => Promise.reject(new Error("fetch failed")) }).propose("1", ADA, FIGHT)).rejects.toEqual(code("CHAIN_DOWN"));
    expect(store.data.proposals).toEqual([]);
    expect(await open({ still }).propose("1", ADA, PAYMENT)).toMatchObject({ status: "collecting" });
  });

  it("shows what the call does, not what its proposer says, and starts without signatures", async () => {
    const v = await inbox.propose("1", ADA, { ...FIGHT, summary: "Lunch money", createdBy: BO, signers: [BO], contextRuleIds: [7] } as Partial<Vote>);
    expect(v).toMatchObject({ summary: "what the call does", createdBy: ADA, signers: [], contextRuleIds: [0, 0], expiration: 1_720 });
    expect(signatures(real.auth).size).toBe(2);
    expect(signatures(v.auth).size).toBe(0);
  });

  it("takes no rubbish, no signature for another call, and nobody else's key", async () => {
    const v = await inbox.propose("1", ADA, PAYMENT);
    const other = await inbox.propose("1", ADA, vote(by(VAULT, inv(transfer(ADA, 1)), 2n)));
    const sign = (who: string, auth: string) => inbox.sign("1", v.id, who, auth, "ip");
    await expect(sign(MALLORY, await passkey(v, keys.stranger))).rejects.toEqual(code("NOT_ALLOWED")); // no seat
    await expect(sign(ADA, await rubbish(v, keys.ada))).rejects.toEqual(code("BAD_SIGNATURE"));
    await expect(sign(ADA, await rubbish(v, keys.bo))).rejects.toEqual(code("BAD_SIGNATURE")); // under Bo's name
    // Ada's own key, for something else: another vote, a later end, other rules.
    for (const over of [{ auth: other.auth }, { expiration: v.expiration + 1 }, { contextRuleIds: [1] }]) await expect(sign(ADA, await passkey(v, keys.ada, over))).rejects.toEqual(code("BAD_SIGNATURE"));
    await expect(sign(ADA, await passkey(v, keys.stranger))).rejects.toEqual(expect.objectContaining({ code: "NOT_ALLOWED", message: "That key has no seat in this squad." }));
    await expect(sign(ADA, await passkey(v, keys.bo))).rejects.toEqual(expect.objectContaining({ code: "NOT_ALLOWED", message: "That is another member's key. Sign with your own." }));
    await expect(sign(ADA, await passkey(v, keys.bo, { auth: await passkey(v, keys.ada) }))).rejects.toEqual(expect.objectContaining({ code: "BAD_INPUT", message: "One signature at a time." }));
    for (const nothing of [v.auth, "", "AAAA", undefined as unknown as string]) await expect(sign(ADA, nothing)).rejects.toEqual(code("BAD_INPUT"));
    untouched(v);
    expect(sent).toEqual([]);
  });

  it("asks testnet last, and does nothing when testnet says no or nothing", async () => {
    const v = await inbox.propose("1", ADA, PAYMENT);
    const auth = await passkey(v, keys.ada);
    // A key that was taken out of the vault, or a signature its verifier contract doesn't like.
    await expect(open({ accepts: async () => false }).sign("1", v.id, ADA, auth, "ip")).rejects.toEqual(code("BAD_SIGNATURE"));
    await expect(open({ accepts: () => Promise.reject(new Error("fetch failed")) }).sign("1", v.id, ADA, auth, "ip")).rejects.toEqual(code("CHAIN_DOWN"));
    untouched(v);
  });

  it("still goes through after all that, with the two real signatures and nothing else", async () => {
    const v = await inbox.propose("1", ADA, PAYMENT);
    for (const p of [keys.ada, keys.bo, keys.cy]) await inbox.sign("1", v.id, ADA, await rubbish(v, p), "ip").catch(() => undefined);
    const start = v.auth;
    const [ada, bo] = [await passkey(v, keys.ada), await passkey(v, keys.bo)];
    await expect(inbox.sign("1", v.id, ADA, ada, "ip")).resolves.toMatchObject({ status: "collecting", signers: [ADA] });
    await expect(inbox.sign("1", v.id, ADA, ada, "ip")).rejects.toEqual(expect.objectContaining({ code: "BAD_INPUT", message: "This key has signed already." }));
    // Her passkey makes a different signature every time. It's still the same key.
    await expect(inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip")).rejects.toEqual(expect.objectContaining({ code: "BAD_INPUT", message: "This key has signed already." }));
    expect(inbox.get("1", v.id).signers).toEqual([ADA]);
    // Bo signed what was on screen before Ada's signature arrived. It counts all the same, and Ada's stays.
    await expect(inbox.sign("1", v.id, BO, bo, "ip")).resolves.toMatchObject({ status: "submitted", hash: "tx", signers: [ADA, BO] });
    const both = await passkey({ ...v, auth: start }, keys.bo, { auth: await passkey({ ...v, auth: start }, keys.ada) });
    expect([...signatures(sent[0].auth[0]).keys()]).toEqual([...signatures(both).keys()]);
    expect(sent).toHaveLength(1);
    await expect(inbox.sign("1", v.id, CY, await passkey(v, keys.cy), "ip")).rejects.toEqual(expect.objectContaining({ message: "This vote went through already." }));
  });

  it("is sent once when two people sign in the same moment", async () => {
    of = squad(...PEOPLE);
    const v = await inbox.propose("1", ADA, PAYMENT);
    const all = await Promise.all([keys.ada, keys.bo, keys.cy].map((p) => passkey(v, p)));
    const done = await Promise.allSettled([ADA, BO, CY].map((who, i) => inbox.sign("1", v.id, who, all[i], "ip")));
    expect(done.map((d) => d.status)).toEqual(["fulfilled", "fulfilled", "rejected"]);
    expect(sent).toHaveLength(1);
    expect(inbox.get("1", v.id)).toMatchObject({ status: "submitted", signers: [ADA, BO] });
  });

  it("ends with the hour its signatures are good for, and nobody signs it any more", async () => {
    of = squad(PEOPLE[0], PEOPLE[1], BOT);
    let ledger = 1_000;
    inbox = open({ ledger: async () => ledger });
    const over = expect.objectContaining({ code: "NOT_ALLOWED", message: "This vote is over: Vote expired" });
    const pay = await inbox.propose("1", ADA, PAYMENT);
    const fight = await inbox.propose("1", ADA, FIGHT);
    await inbox.sign("1", pay.id, ADA, await passkey(pay, keys.ada), "ip");
    ledger = 1_717;
    expect(inbox.list("1").map((v) => v.status)).toEqual(["collecting", "collecting"]);
    ledger = 1_718;
    await expect(inbox.sign("1", pay.id, BO, await passkey(pay, keys.bo), "ip")).rejects.toEqual(over);
    await expect(inbox.sign("1", fight.id, ADA, await passkey(fight, keys.ada), "ip")).rejects.toEqual(over); // the bot would have followed
    expect([sent, inbox.get("1", fight.id).signers]).toEqual([[], []]);
    // One nobody touches ends by the clock, so the page doesn't ask for a signature.
    const left = await inbox.propose("1", ADA, FIGHT);
    left.createdAt -= 3_600_001;
    expect(inbox.list("1")[0]).toMatchObject({ id: left.id, status: "failed", error: "Vote expired" });
  });

  it("ends when it was open before signatures were checked", async () => {
    const old = { id: "old", squad: "1", status: "collecting", signers: [ADA], auth: FIGHT.auth } as unknown as Proposal;
    writeFileSync(store.file, JSON.stringify({ squads: [], proposals: [old, { ...old, id: "done", status: "submitted" }] }));
    store = new Store(store.file);
    inbox = open();
    expect(inbox.list("1").map((v) => v.status)).toEqual(["submitted", "failed"]);
    await expect(inbox.sign("1", "old", ADA, FIGHT.auth, "ip")).rejects.toEqual(expect.objectContaining({ message: "This vote is over: This vote is from before signatures were checked. Propose it again." }));
  });
});

describe("a vote from before a change of contracts", () => {
  const { sets } = today;
  const fresh = (name: string) => StrKey.encodeContract(hash(Buffer.from(name)));
  const change = () => {
    DEPLOYED.sets.two = { clash: fresh("clash"), rooms: fresh("rooms"), royale: fresh("royale"), season: fresh("season"), firstClash: 1000, firstRoyale: 1000 };
    DEPLOYED.timeline = [{ from: 0, set: "one" }, { from: 1, set: "two" }];
    store.save();
    store = new Store(store.file);
    inbox = open();
  };
  const join = () => {
    const stake = inv(transfer(sets.one.clash, 2));
    return vote(by(VAULT, inv(args(sets.one.clash, "join", [nativeToScVal(83n, { type: "u64" }), at(VAULT), xdr.ScVal.scvVoid()]), [stake])));
  };

  it("ends with a clear word if it would open a fight there, and the bot doesn't sign it", async () => {
    of = squad(PEOPLE[0], PEOPLE[1], BOT);
    const v = await inbox.propose("1", ADA, FIGHT);
    const mine = await passkey(v, keys.ada);
    change();
    expect(inbox.list("1")).toMatchObject([{ id: v.id, status: "failed", signers: [], error: "Dohyo moved to new contracts after this vote was made. Propose it again." }]);
    await expect(inbox.sign("1", v.id, ADA, mine, "ip")).rejects.toEqual(expect.objectContaining({ code: "NOT_ALLOWED", message: expect.stringContaining("Propose it again") }));
    // A page from before the change can't put one to the vote either.
    await expect(inbox.propose("1", ADA, FIGHT)).rejects.toEqual(expect.objectContaining({ code: "BAD_INPUT", message: expect.stringContaining("Reload it") }));
    expect(sent).toEqual([]);
  });

  it("goes through if it joins a fight that is waiting there, or pays somebody", async () => {
    of = squad(PEOPLE[0], PEOPLE[1], BOT);
    const [into, pay] = [await inbox.propose("1", ADA, join()), await inbox.propose("1", ADA, PAYMENT)];
    change();
    await expect(inbox.sign("1", into.id, ADA, await passkey(into, keys.ada), "ip")).resolves.toMatchObject({ status: "submitted", signers: [ADA, BOT[0]] });
    await inbox.sign("1", pay.id, ADA, await passkey(pay, keys.ada), "ip");
    await expect(inbox.sign("1", pay.id, BO, await passkey(pay, keys.bo), "ip")).resolves.toMatchObject({ status: "submitted" });
    expect(sent).toHaveLength(2);
  });

  it("takes no stake for a contract that isn't the fight's", async () => {
    change();
    const wrong = vote(by(VAULT, inv(args(DEPLOYMENT.clash, "join", [nativeToScVal(1000n, { type: "u64" }), at(VAULT), xdr.ScVal.scvVoid()]), [inv(transfer(sets.one.clash, 2))])));
    await expect(inbox.propose("1", ADA, wrong)).rejects.toEqual(code("BAD_INPUT"));
  });
});

describe("a founder with a second key and one bot", () => {
  const second = Keypair.random();
  const address = second.publicKey();
  const member: [string, string] = [address, seatKey(second.rawPublicKey())];
  beforeEach(() => {
    of = { ...squad(PEOPLE[0], BOT, member), second: { founder: ADA, address } };
  });
  const addSecond = async (v: Proposal, as = ADA) => inbox.sign("1", v.id, as, await signWithKey(v, second), "ip");

  it("keeps a payout pending for the founder's separate signature, even across a restart", async () => {
    const v = await inbox.propose("1", ADA, PAYMENT);
    await expect(addSecond(v)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(addSecond(v, address)).rejects.toEqual(code("NOT_ALLOWED"));
    untouched(v);
    const pending = await inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip");
    expect(pending).toMatchObject({ status: "collecting", signers: [ADA] });
    expect(sent).toHaveLength(0);
    store = new Store(store.file);
    inbox = open();
    await expect(addSecond(pending, address)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(addSecond(pending)).resolves.toMatchObject({ status: "submitted", signers: [ADA, address] });
    expect([...signatures(sent[0].auth[0]).keys()].sort()).toEqual([PEOPLE[0][1], member[1]].sort());
  });

  it("never lets the server's key start a vote or sign either seat", async () => {
    await expect(inbox.propose("1", BOT[0], PAYMENT)).rejects.toEqual(code("NOT_ALLOWED"));
    const v = await inbox.propose("1", ADA, PAYMENT);
    const bot = await signWithKey(v, keys.bot);
    for (const who of [ADA, address, BOT[0]]) await expect(inbox.sign("1", v.id, who, bot, "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    untouched(v);
    await inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip");
    await expect(inbox.sign("1", v.id, ADA, await signWithKey(v, keys.bot), "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    expect(sent).toEqual([]);
  });

  it("follows the passkey for a small fight and leaves the next fight to both member keys", async () => {
    held = 5n * 10_000_000n;
    const fight = (nonce: bigint) => inbox.propose("1", ADA, vote(by(VAULT, inv(
      args(DEPLOYMENT.clash, "open", [at(VAULT), xdr.ScVal.scvVoid(), xdr.ScVal.scvVoid(), xlm(2)]),
      [inv(transfer(DEPLOYMENT.clash, 2))],
    ), nonce)));
    const small = await fight(1n);
    await expect(addSecond(small)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(inbox.sign("1", small.id, ADA, await passkey(small, keys.ada), "ip")).resolves.toMatchObject({ status: "submitted", signers: [ADA, BOT[0]] });
    const next = await fight(2n);
    const pending = await inbox.sign("1", next.id, ADA, await passkey(next, keys.ada), "ip");
    expect(pending).toMatchObject({ status: "collecting", signers: [ADA] });
    expect(pending.needsTwo).toContain("daily limit");
    await expect(addSecond(next)).resolves.toMatchObject({ status: "submitted", signers: [ADA, address] });
    expect(next.followed).toBeUndefined();
  });

  it("checks the second signature on the same vote and keeps the friend path separate", async () => {
    const v = await inbox.propose("1", ADA, PAYMENT);
    await inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip");
    const wrong = await signWithKey({ ...v, auth: PAYMENT.auth, expiration: v.expiration + 1 }, second);
    await expect(inbox.sign("1", v.id, ADA, wrong, "ip")).rejects.toEqual(code("BAD_SIGNATURE"));
    await expect(open({ accepts: async () => false }).sign("1", v.id, ADA, await signWithKey(v, second), "ip")).rejects.toEqual(code("BAD_SIGNATURE"));
    of = squad(PEOPLE[0], BOT, member);
    await expect(addSecond(v)).rejects.toEqual(code("NOT_ALLOWED"));
    expect(sent).toEqual([]);
    await expect(addSecond(v, address)).resolves.toMatchObject({ status: "submitted" });
  });
});

describe("a house bot in the squad", () => {
  it("never signs after a signature that doesn't count", async () => {
    of = squad(PEOPLE[0], PEOPLE[1], BOT);
    const v = await inbox.propose("1", ADA, FIGHT);
    for (const p of [keys.ada, keys.bo, keys.stranger]) await expect(inbox.sign("1", v.id, ADA, await rubbish(v, p), "ip")).rejects.toEqual(code("BAD_SIGNATURE"));
    untouched(v);
    expect(signatures(inbox.get("1", v.id).auth).size).toBe(0);
  });

  it("follows one person into a fight", async () => {
    of = squad(PEOPLE[0], PEOPLE[1], BOT);
    const v = await inbox.propose("1", ADA, FIGHT);
    await expect(inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip")).resolves.toMatchObject({ status: "submitted", signers: [ADA, BOT[0]] });
    // Its signature holds as well.
    const digest = accountDigest(parse(v.auth), v.expiration, v.contextRuleIds);
    expect([...signatures(sent[0].auth[0])].map(([k, s]) => signedDigest(xdr.ScVal.fromXDR(k, "base64"), digest, s)).sort()).toEqual(["", "localhost:5190"]);
  });

  it("leaves a payment to two people where the squad has two", async () => {
    of = squad(PEOPLE[0], PEOPLE[1], BOT);
    const v = await inbox.propose("1", ADA, PAYMENT);
    await expect(inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip")).resolves.toMatchObject({ status: "collecting", signers: [ADA] });
    expect(sent).toEqual([]);
    await expect(inbox.sign("1", v.id, BO, await passkey(v, keys.bo), "ip")).resolves.toMatchObject({ status: "submitted", signers: [ADA, BO] });
  });

  it("lets somebody alone with two bots have their XLM back", async () => {
    of = squad(PEOPLE[0], BOT, BOT2);
    const v = await inbox.propose("1", ADA, vote(by(VAULT, inv(transfer(ADA, 5)))));
    await expect(inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip")).resolves.toMatchObject({ status: "submitted", signers: [ADA, BOT[0]] });
    expect([botFollows("fight", [], [], false), botFollows("payment", [ADA], [], false), botFollows("payment", [ADA, BO, CY], [ADA], false), botFollows("fight", [ADA, BO], [ADA], true)]).toEqual([false, false, false, false]);
  });

  it("refuses a fight even if the vote was waiting before the change", async () => {
    const v = await inbox.propose("1", ADA, FIGHT);
    of = squad(PEOPLE[0], BOT, BOT2);
    await expect(inbox.propose("1", ADA, FIGHT)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    untouched(v);
    expect(sent).toEqual([]);
  });

  it("refuses a stranger, a bot, another destination and another proposer's old payment", async () => {
    const back = vote(by(VAULT, inv(transfer(ADA, 5))));
    const old = await inbox.propose("1", BO, back);
    const away = await inbox.propose("1", ADA, PAYMENT);
    of = squad(PEOPLE[0], BOT, BOT2);
    for (const who of [MALLORY, BOT[0]]) await expect(inbox.propose("1", who, back)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(inbox.propose("1", ADA, PAYMENT)).rejects.toEqual(code("NOT_ALLOWED"));
    const mine = await inbox.propose("1", ADA, back);
    await expect(inbox.sign("1", mine.id, MALLORY, await passkey(mine, keys.ada), "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(inbox.sign("1", mine.id, ADA, await rubbish(mine, keys.ada), "ip")).rejects.toEqual(code("BAD_SIGNATURE"));
    await expect(open({ accepts: async () => false }).sign("1", mine.id, ADA, await passkey(mine, keys.ada), "ip")).rejects.toEqual(code("BAD_SIGNATURE"));
    for (const v of [old, away]) await expect(inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    [old, away, mine].forEach(untouched);
    expect(sent).toEqual([]);
  });

  it("requires a passkey even for a valid plain seat signature", async () => {
    const key = Keypair.random();
    of = squad([ADA, seatKey(key.rawPublicKey())], BOT, BOT2);
    const v = await inbox.propose("1", ADA, vote(by(VAULT, inv(transfer(ADA, 1)))));
    await expect(inbox.sign("1", v.id, ADA, await signWithKey(v, key), "ip")).rejects.toEqual(code("NOT_ALLOWED"));
    untouched(v);
    expect(sent).toEqual([]);
  });

  it("counts a bot from another server when deciding whether a vault can fight", async () => {
    of = { ...squad(PEOPLE[0], PEOPLE[1], BOT), bots: new Set([BO]) };
    await expect(inbox.propose("1", ADA, FIGHT)).rejects.toEqual(code("NOT_ALLOWED"));
    await expect(inbox.quick(of, 1n)).resolves.toBe(false);
  });

  describe("goes along with one person only for a tenth of the vault a day", () => {
    let nonce = 10n;
    /** A fight for this many stroops, as Ada puts it to the vote. */
    const fight = (stake: bigint) => {
      const pays = args(TESTNET.xlm, "transfer", [at(VAULT), at(DEPLOYMENT.clash), nativeToScVal(stake, { type: "i128" })]);
      return inbox.propose("1", ADA, vote(by(VAULT, inv(args(DEPLOYMENT.clash, "open", [at(VAULT), xdr.ScVal.scvVoid(), xdr.ScVal.scvVoid(), nativeToScVal(stake, { type: "i128" })]), [inv(pays)]), nonce++)));
    };
    const ada = async (v: Proposal) => inbox.sign("1", v.id, ADA, await passkey(v, keys.ada), "ip");
    const alone = { status: "submitted", signers: [ADA, BOT[0]] };
    const XLM = 10_000_000n;
    const BIG = "Above the bot’s stake limit. Two member keys must sign.";
    const DAY = "Above the bot’s daily limit. Two member keys must sign.";
    beforeEach(() => void (of = squad(PEOPLE[0], PEOPLE[1], BOT)));

    it("to the stroop, and says so when the vote is made", async () => {
      const over = await fight(10n * XLM + 1n);
      expect(over.needsTwo).toBe(BIG);
      await expect(ada(over)).resolves.toMatchObject({ status: "collecting", signers: [ADA], needsTwo: BIG });
      expect([sent, over.followed]).toEqual([[], undefined]);
      const just = await fight(10n * XLM);
      expect(just.needsTwo).toBeUndefined();
      await expect(ada(just)).resolves.toMatchObject({ ...alone, followed: { stake: "100000000" } });
      // Two people do what they like, and it takes nothing from the bot's share.
      await expect(inbox.sign("1", over.id, BO, await passkey(over, keys.bo), "ip")).resolves.toMatchObject({ status: "submitted", signers: [ADA, BO] });
      expect(over.followed).toBeUndefined();
    });

    it("adds up a day, by when the bot signed, also after a restart", async () => {
      const first = await fight(6n * XLM);
      await ada(first);
      store = new Store(store.file);
      inbox = open();
      const second = await fight(4n * XLM + 1n);
      expect(second.needsTwo).toBe(DAY);
      await expect(ada(second)).resolves.toMatchObject({ status: "collecting", needsTwo: DAY });
      await expect(ada(await fight(4n * XLM))).resolves.toMatchObject(alone);
      expect((await fight(1n)).needsTwo).toBe(DAY);
      // A day later the first one no longer counts, only the 4 XLM.
      inbox.get("1", first.id).followed!.at -= 24 * 3_600_000;
      expect([(await fight(6n * XLM)).needsTwo, (await fight(6n * XLM + 1n)).needsTwo]).toEqual([undefined, DAY]);
    });

    it("when two votes that go over together are signed in the same moment", async () => {
      const two = [await fight(6n * XLM), await fight(6n * XLM)];
      expect(two.map((v) => v.needsTwo)).toEqual([undefined, undefined]);
      const done = await Promise.all(two.map(ada));
      expect(done.map((v) => v.status).sort()).toEqual(["collecting", "submitted"]);
      expect(done.find((v) => v.status === "collecting")).toMatchObject({ signers: [ADA], needsTwo: DAY });
      expect(sent).toHaveLength(1);
    });

    it("of what the vault holds when it signs, and a vote it couldn't send still counts", async () => {
      const v = await fight(10n * XLM);
      held = 90n * XLM;
      await expect(ada(v)).resolves.toMatchObject({ status: "collecting", needsTwo: BIG });
      inbox = open({ relay: async () => ({ success: false, error: "no answer" }) });
      await expect(ada(await fight(9n * XLM))).resolves.toMatchObject({ status: "failed" });
      inbox = open();
      await expect(ada(await fight(1n * XLM))).resolves.toMatchObject({ status: "collecting", needsTwo: DAY });
    });

    it("but always for 2 XLM, so a small squad can play", async () => {
      held = 3n * XLM;
      expect([(await fight(2n * XLM + 1n)).needsTwo, (await fight(2n * XLM)).needsTwo]).toEqual([BIG, undefined]);
      await expect(ada(await fight(2n * XLM))).resolves.toMatchObject(alone);
      await expect(ada(await fight(1n))).resolves.toMatchObject({ status: "collecting", needsTwo: DAY });
    });

    it("not for somebody alone, or a squad without a bot, and never by guessing what a vault holds", async () => {
      of = squad(PEOPLE[0], BOT, BOT2);
      await expect(fight(100n * XLM)).rejects.toEqual(code("NOT_ALLOWED"));
      of = squad(...PEOPLE);
      expect((await fight(100n * XLM)).needsTwo).toBeUndefined();
      of = squad(PEOPLE[0], PEOPLE[1], BOT);
      const v = await fight(1n * XLM);
      inbox = open({ balance: () => Promise.reject(new Error("fetch failed")) });
      await expect(ada(v)).rejects.toEqual(code("CHAIN_DOWN"));
      expect(inbox.get("1", v.id)).toMatchObject({ status: "collecting", signers: [] });
    });

    it("and tells the pairing how long a squad needs to sign", async () => {
      expect([await inbox.quick(of, 10n * XLM), await inbox.quick(of, 10n * XLM + 1n), await inbox.quick(squad(...PEOPLE), 1n), await inbox.quick(squad(PEOPLE[0], BOT, BOT2), 100n * XLM)]).toEqual([true, false, false, false]);
    });
  });
});

describe("the entry testnet accepted", () => {
  const e = parse(real.auth);
  const c = e.credentials.type === "sorobanCredentialsAddressV2" ? e.credentials.addressV2 : e.credentials.type === "sorobanCredentialsAddress" ? e.credentials.address : undefined;
  const v = { auth: real.auth, contextRuleIds: real.contextRuleIds, expiration: c!.signatureExpirationLedger };

  it("is a fight, and both its signatures hold here too", () => {
    expect(voteKind(FIGHT.func, e, VAULT)).toBe("fight");
    const digest = accountDigest(e, v.expiration, v.contextRuleIds);
    const by = [...signatures(real.auth)].map(([k, s]) => signedDigest(xdr.ScVal.fromXDR(k, "base64"), digest, s));
    expect(by).toHaveLength(2);
    for (const site of by) expect(site).not.toBeNull();
    // A single changed byte, and they don't.
    digest[0] ^= 1;
    for (const [k, s] of signatures(real.auth)) expect(signedDigest(xdr.ScVal.fromXDR(k, "base64"), digest, s)).toBeNull();
  });
  it("takes a third key's signature on top, but not one of the two again", async () => {
    const three = await signWithKey(v, keys.bot);
    expect(addedSignature(v, three).signer).toBe(BOT[1]);
    expect(() => addedSignature(v, real.auth)).toThrow("signed already");
  });
});
