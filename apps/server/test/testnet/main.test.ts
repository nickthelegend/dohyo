/**
 * The whole way, on the real testnet: main.ts as it runs in production, a real smart account made by a script, its
 * passkey, SDF's web-auth contract, and the app's own client over HTTP. The house bots and the keeper are off, because
 * another server may be running them.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Address, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  Agon, INCLUSION_FEE, JOIN_LEAD, SocialClient, TESTNET, contractId, fund, fundFromFriendbot, hostCall, inviteMessage, market, memorySessions, nextBoundary, pay, returnOf, ruleIdsFor, sendWithKeypair, server, squadChannel,
  statusOf, stroopsToXlm, vaultCall, verifyProof, webAuthArgs, webAuthEntry, writeEntries, xlmBalance, xlmToStroops, type SocialEvent,
} from "@agon/sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners, type AuthDigestSigner } from "smart-account-kit";
import { Inbox } from "../../src/inbox.ts";
import { Relay, type RelayResult } from "../../src/relay.ts";
import { Db } from "../../src/social/db.ts";
import { Facts, Feed } from "../../src/social/facts.ts";
import { describeVote } from "../../src/social/votes.ts";
import { chainAccepts, findSquad } from "../../src/squads.ts";
import { Store, type Proposal } from "../../src/store.ts";
import { ScriptPasskey, makeAccount } from "./script-account.ts";

const SITE = "http://localhost:5190";
const BOTH = 180_000;
/** Something in the key's place, no amount to spend, and an address where nothing listens. */
const COACH = { ANTHROPIC_API_KEY: "not-a-key", AGON_ANTHROPIC_ENV: "", COACH_DAILY_USD: "", ANTHROPIC_BASE_URL: "http://127.0.0.1:9" };
const passkey = new ScriptPasskey();
let ada = "";
let main: ChildProcess;
let base = "";
let log = "";

const free = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
const until = async <T>(what: string, fn: () => Promise<T | undefined | false> | T | undefined | false, ms = 60_000): Promise<T> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`waited ${ms / 1000} s for ${what}. The server said:\n${log.slice(-2_000)}`);
};
const client = () => new SocialClient({ server: base, sessions: memorySessions(), origin: SITE });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "agon-main-"));
  // The old file, with a name and a line nobody signed.
  writeFileSync(join(dir, "agon.json"), JSON.stringify({ chat: [{ id: 1, room: 1, author: "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6", name: "Ada", text: "from before", at: 1_000 }], squads: [], proposals: [], names: {}, nextChat: 2 }));
  const port = await free();
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, AGON_SERVER_PORT: String(port), AGON_DATA: join(dir, "agon.json"), AGON_KEYS: join(dir, "keys.json"), AGON_HOUSE: "off", AGON_KEEPER: "off", AGON_WEB_DIST: "", ...COACH };
  main = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], { cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [main.stdout!, main.stderr!]) s.on("data", (d) => void (log += d));
  const [made] = await Promise.all([makeAccount(passkey), until("sign-in to be ready", () => /sign-in ready/.test(log), 120_000)]);
  ada = made.address;
  console.log(`smart account ${ada}\nmade in ${made.hash} for ${stroopsToXlm(made.fee)} XLM`);
}, BOTH);
afterAll(async () => {
  if (!main || main.exitCode !== null) return;
  const gone = new Promise((ok) => main.once("exit", ok));
  main.kill("SIGTERM");
  await gone;
});

it("signs in with the passkey over HTTP, talks in a room, and is heard live", async () => {
  const me = client();
  const s = await me.signIn(ada, passkey.signEntry(SITE));
  expect(s.account).toBe(ada);
  const heard: SocialEvent[] = [];
  const out = client();
  const stop = out.listen({ onEvent: (e) => heard.push(e) });
  await until("the stream", () => heard.some((e) => e.type === "hello"));
  await out.look(["room:1"]);
  await until("the rooms to be read", () => out.messages("room:1").then(() => true, () => false));
  const m = await me.say("room:1", { text: "Signed with a passkey" });
  expect(m).toMatchObject({ author: ada, signed: true });
  await until("the message", () => heard.some((e) => e.type === "message" && e.message.id === m.id));
  expect((await out.messages("room:1")).messages.map((x) => [x.text, x.signed])).toEqual([["from before", false], ["Signed with a passkey", true]]);
  stop();

  // Anybody can check that this account wrote it, without trusting this server: with the app's own code, and with the script.
  const proof = await out.proof(m.id);
  const checked = await verifyProof(proof, m);
  expect(checked.steps.filter((s) => !s.ok)).toEqual([]);
  expect(checked.steps).toHaveLength(5);
  // Another passkey's approval has a good signature too. Only the account's contract says that it isn't its own.
  const entry = xdr.decodeArray(xdr.SorobanAuthorizationEntry, proof.approval, "base64")[0];
  const forged = await new ScriptPasskey().signEntry(SITE)(webAuthEntry(ada, webAuthArgs(entry), 7n).toXDR("base64"), 100);
  const lie = await verifyProof({ ...proof, approval: writeEntries([xdr.SorobanAuthorizationEntry.fromXDR(forged, "base64")]) }, m);
  expect(lie.steps.map((s) => s.ok)).toEqual([true, true, true, true, false]);
  const script = spawnSync("pnpm", ["-s", "verify:message", String(m.id)], { cwd: fileURLToPath(new URL("../../../..", import.meta.url)), env: { ...process.env, AGON_SERVER: base }, encoding: "utf8" });
  console.log(script.stdout + script.stderr);
  expect([script.status, script.stdout.includes("Signed by this account."), script.stdout.includes("✗")]).toEqual([0, true, false]);
  const [before] = (await out.messages("room:1")).messages;
  await expect(out.proof(before.id)).rejects.toMatchObject({ code: "NOT_FOUND", message: expect.stringContaining("before chat was signed") });

  // A key alone leaves the coach off, and the old route wants a sign-in like the new one.
  const off = "Setup required: COACH_DAILY_USD, what the coach may spend a day, is not set on the server.";
  expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ coach: false, coachOff: off });
  expect((await fetch(`${base}/coach`, { method: "POST", body: JSON.stringify({ question: "hello?" }) })).status).toBe(401);
  await expect(me.coach("hello?")).rejects.toMatchObject({ code: "SETUP_REQUIRED", message: off });
}, BOTH);

it("a card can only show a fight that is on testnet", async () => {
  const me = client();
  await me.signIn(ada, passkey.signEntry(SITE));
  const m = await me.say("room:1", { card: { kind: "clash", id: "86" } });
  const real = await new Agon().clash.get(86n);
  expect(m.card).toMatchObject({ kind: "clash", id: "86", a: { player: real.creator }, b: { player: real.joiner ?? null }, stake: String(real.stake), winner: real.winner ?? null });
  await expect(me.say("room:1", { card: { kind: "clash", id: "99999999" } })).rejects.toMatchObject({ code: "NOT_ON_CHAIN" });
  await expect(me.say("room:1", { card: { kind: "bet", room: 1, lockTs: 1_797_500_100, player: ada } })).rejects.toMatchObject({ code: "NOT_ON_CHAIN" });
  await expect(me.say("room:1", { text: "I won", card: { kind: "clash", id: "86", winner: ada } as never })).rejects.toMatchObject({ code: "BAD_INPUT" });
}, BOTH);

it("a player's own limit stops the relay before it pays, in a second browser too, and never stops them calling a fight off", async () => {
  const [me, again] = [client(), client()];
  await me.signIn(ada, passkey.signEntry(SITE));
  await again.signIn(ada, passkey.signEntry(SITE));
  await Promise.all([fundFromFriendbot(ada), until("the relay's account", () => /relay and keeper funded/.test(log), 120_000)]);
  const agon = new Agon();
  const relay = async (tx: { built?: Parameters<typeof hostCall>[0] }) => {
    const c = hostCall(tx.built!);
    const until = (await server.getLatestLedger()).sequence + 60;
    // One rule for the call and one for the transfer under it.
    const auth = await Promise.all(c.auth.map((a) => signAuthEntryWithSigners(a, [passkey.at(SITE)], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: ruleIdsFor(xdr.SorobanAuthorizationEntry.fromXDR(a, "base64"), 0), expiration: until })));
    const r = await fetch(`${base}/relay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ func: c.func, auth }) });
    return (await r.json()) as RelayResult;
  };
  // Only an account nobody has may join, so that no bot takes it.
  const open = async () => agon.clash.open({ creator: ada, a: { market: { feed: market("ETH").feed, symbol: "ETH" }, up: true }, stake: xlmToStroops(1), startTs: nextBoundary(JOIN_LEAD + 60), rounds: 1, invited: Keypair.random().publicKey() });

  expect(await me.act("play.limits", { fights: 1 })).toMatchObject({ fights: { most: 1, today: 0 } });
  const first = await relay(await open());
  expect(first).toMatchObject({ success: true });
  const hash = first.data!.hash;
  expect(await again.limits()).toMatchObject({ fights: { most: 1, today: 1 }, xlm: { today: String(xlmToStroops(1)) } });
  expect(await relay(await open())).toEqual({ success: false, code: "PLAY_LIMIT", error: "This app won't start more fights today. You set 1 a day as your most. It resets at 00:00 UTC." });
  await again.act("play.break", { days: 30 });
  const id = await returnOf<bigint>(hash);
  const off = await relay(await agon.clash.cancel(id));
  expect(off).toMatchObject({ success: true });
  expect(statusOf((await agon.clash.get(id)).status)).toBe("Cancelled");
  console.log(`clash ${id} opened in ${hash}, called off on a break in ${off.data!.hash}`);

  // How a call's fate is looked up when the relay couldn't tell.
  const db = new Db(":memory:");
  const feed = new Feed(db, new Facts(db));
  const never = Buffer.from(ed25519.utils.randomSecretKey()).toString("hex");
  expect(await Promise.all([feed.fate(hash, Date.now()), feed.fate(never, Date.now()), feed.fate(never, Date.now() - 600_000)])).toEqual(["landed", "unknown", "failed"]);
}, BOTH);

it("the podium, a profile and Discover say what the contracts say", async () => {
  const out = client();
  const agon = new Agon();
  const p = await until("the podium", () => out.podium().catch(() => false as const));
  const week = await agon.season.summary(await agon.season.season());
  expect([p.from, p.to]).toEqual([Number(week.start_ts), Number(week.end_ts)]);
  const all = await out.discover();
  expect(all.length).toBeGreaterThanOrEqual(21);
  for (const s of [all[0], ...p.squads]) {
    const r = await agon.squads.record(BigInt(s.id));
    expect(s.facts).toMatchObject({ wins: r.stats.wins, losses: r.stats.losses, balance: String(r.balance) });
  }
  const talos = (await agon.clash.get(86n)).winner!;
  const [profile, stats] = [await out.profile(talos), await agon.clash.stats(talos)];
  expect(Math.abs(profile.record!.wins - stats.wins)).toBeLessThanOrEqual(1); // a fight may end between the two reads
  expect(profile.lastFights.length).toBeGreaterThan(0);
}, BOTH);

// It leaves a squad on testnet for good, so it runs when asked: AGON_FOUND_SQUAD=1.
it.runIf(process.env.AGON_FOUND_SQUAD)("a squad founded on chain opens its #general to its founder and nobody else, only its members' own signatures count on a vote, and the bot tells what the vault paid", async () => {
  const kp = Keypair.random();
  await fund(server, TESTNET.friendbot, kp.publicKey());
  const agon = new Agon(kp.publicKey());
  const invite = ed25519.utils.randomSecretKey();
  const tx = await agon.squads.create({ founder: kp.publicKey(), name: "Demo Chat Check", memberName: "Script", key: kp.rawPublicKey(), invite: ed25519.getPublicKey(invite) });
  const sent = await sendWithKeypair(agon.squads.h, tx, kp);
  const [id] = await agon.squads.of(kp.publicKey());
  console.log(`squad ${id} on ${contractId("squads")} in ${sent.hash}`);

  const founder = client();
  // A plain Stellar account signs the same entry with its own key.
  const { authorizeEntry } = await import("@stellar/stellar-sdk");
  await founder.signIn(kp.publicKey(), async (entry, until) => (await authorizeEntry(xdr.SorobanAuthorizationEntry.fromXDR(entry, "base64"), kp, until, TESTNET.passphrase)).toXDR("base64"));
  const page = await until("the server to see the squad", () => founder.squad(String(id)).catch(() => false as const));
  expect(page).toMatchObject({ name: "Demo Chat Check", role: "captain", counts: { keyholders: 1, friends: 0 } });
  const general = squadChannel(id);
  const hi = await founder.say(general, { text: "First" });
  expect((await founder.react(hi.id, "🔥", true)).reactions).toEqual([{ emoji: "🔥", count: 1, mine: true }]);

  const other = client();
  await other.signIn(ada, passkey.signEntry(SITE));
  await expect(other.messages(general)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
  await expect(other.say(general, { text: "let me in" })).rejects.toMatchObject({ code: "NOT_ALLOWED" });

  // Two more take their seats, which opens the vault: Ada with a passkey, and a plain key. It gets 5 XLM.
  const third = Keypair.random();
  await Promise.all([fund(server, TESTNET.friendbot, third.publicKey()), until("the relay's account", () => /relay and keeper funded/.test(log), 120_000)]);
  const pass = (who: string) => ed25519.sign(inviteMessage(id, who), invite);
  const seat = hostCall((await agon.squads.join({ id, who: ada, name: "Ada", key: Buffer.concat([passkey.publicKey, passkey.credential]), pass: pass(ada) })).built!);
  const signed = await passkey.signEntry(SITE)(seat.auth[0], (await server.getLatestLedger()).sequence + 60);
  const seated = (await (await fetch(`${base}/relay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ func: seat.func, auth: [signed] }) })).json()) as RelayResult;
  expect(seated).toMatchObject({ success: true });
  const theirs = new Agon(third.publicKey());
  await sendWithKeypair(theirs.squads.h, await theirs.squads.join({ id, who: third.publicKey(), name: "Script 3", key: third.rawPublicKey(), pass: pass(third.publicKey()) }), third);
  const vault = (await agon.squads.get(id)).vault!;
  const move = (from: string, to: string, xlm: string) => Operation.invokeContractFunction({ contract: TESTNET.xlm, function: "transfer", args: [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(xlmToStroops(xlm), { type: "i128" })] });
  const build = async (op: xdr.Operation) => {
    const t = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
    const sim = await server.simulateTransaction(t);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    return { tx: t, sim };
  };
  expect((await pay(server, kp, () => build(move(kp.publicKey(), vault, "5")))).got.status).toBe("SUCCESS");
  const payment = async (to: string, xlm: string) => {
    const { tx: bare, sim } = await build(move(vault, to, xlm));
    const call = hostCall(rpc.assembleTransaction(bare, sim).build());
    return { func: call.func, auth: call.auth[0] };
  };

  // A stranger with a sign-in of their own tries to empty it.
  const mallory = Keypair.random();
  await fund(server, TESTNET.friendbot, mallory.publicKey());
  const stranger = client();
  await stranger.signIn(mallory.publicKey(), async (entry, until) => (await authorizeEntry(xdr.SorobanAuthorizationEntry.fromXDR(entry, "base64"), mallory, until, TESTNET.passphrase)).toXDR("base64"));
  const theft = await payment(mallory.publicKey(), "4");
  const votes = `/squads/${id}/proposals`;
  expect((await fetch(base + votes, { method: "POST", body: JSON.stringify({ ...theft, summary: "Lunch money", createdBy: kp.publicKey() }) })).status).toBe(401);
  await expect(stranger.game("POST", votes, { ...theft, createdBy: kp.publicKey() })).rejects.toMatchObject({ code: "NOT_ALLOWED" });

  // A member's vote, and what doesn't count on it.
  const start = await founder.game<Proposal>("POST", votes, { ...(await payment(ada, "1.25")), summary: "Lunch money" });
  expect(start).toMatchObject({ summary: `Send 1.25 XLM to Ada, ${ada.slice(0, 4)}…${ada.slice(-4)}`, createdBy: kp.publicKey(), signers: [] });
  const sign = (v: Proposal, by: AuthDigestSigner, auth = v.auth) => signAuthEntryWithSigners(auth, [by], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: v.contextRuleIds, expiration: v.expiration });
  const plain = (k: Keypair) => new Ed25519Signer(k as never, TESTNET.oz.ed25519Verifier);
  const at = `${votes}/${start.id}`;
  await expect(stranger.game("POST", at, { auth: await sign(start, plain(mallory)), signer: kp.publicKey() })).rejects.toMatchObject({ code: "NOT_ALLOWED" });
  await expect(other.game("POST", at, { auth: await sign(start, { signer: passkey.at(SITE).signer, signAuthDigest: () => Buffer.alloc(64, 7) }) })).rejects.toMatchObject({ code: "BAD_SIGNATURE" });
  await expect(other.game("POST", at, { auth: await sign(start, passkey.at(SITE), theft.auth) })).rejects.toMatchObject({ code: "BAD_SIGNATURE" }); // her own key, for another call
  await expect(founder.game("POST", at, { auth: await sign(start, passkey.at(SITE)) })).rejects.toMatchObject({ code: "NOT_ALLOWED" }); // a good signature, sent by somebody else
  expect(await founder.game<Proposal[]>("GET", votes)).toMatchObject([{ id: start.id, status: "collecting", signers: [] }]);

  // It still goes through: a plain key and a passkey, both as signed on the page they first saw.
  expect(await founder.game("POST", at, { auth: await sign(start, plain(kp)) })).toMatchObject({ status: "collecting", signers: [kp.publicKey()] });
  const vote = await other.game<Proposal>("POST", at, { auth: await sign(start, passkey.at(SITE)) });
  expect(vote).toMatchObject({ status: "submitted", signers: [kp.publicKey(), ada] });
  console.log(`vault ${vault} paid in ${vote.hash}`);
  const said = await until("the bot to say what the vault paid", async () => (await founder.messages(general)).messages.find((m) => m.hash === vote.hash));
  expect(said).toMatchObject({ by: "bot", text: "The vault paid Ada 1.25 XLM." });
  expect((await founder.squad(String(id))).facts.balance).toBe(String(xlmToStroops("3.75")));

  // The third seat as a house bot's: it leaves a payment alone after one of two people, and follows one into a fight.
  const relay = Keypair.random();
  await fund(server, TESTNET.friendbot, relay.publicKey());
  const inbox = new Inbox({
    store: new Store(join(mkdtempSync(join(tmpdir(), "agon-inbox-")), "agon.json")), squad: findSquad, accepts: chainAccepts, ledger: async () => (await server.getLatestLedger()).sequence, balance: xlmBalance, describe: (auth) => describeVote(() => "", auth),
    relay: (call, visitor) => new Relay(relay).handle(call, visitor), isHouse: (a) => a === third.publicKey(), bot: () => ({ address: third.publicKey(), kp: third }), over: () => undefined,
  });
  const small = await inbox.propose(String(id), ada, await payment(ada, "1"));
  expect(await inbox.sign(String(id), small.id, ada, await sign(small, passkey.at(SITE)), "test")).toMatchObject({ status: "collecting", signers: [ada] });
  const eth = (up: boolean) => ({ market: { feed: market("ETH").feed, symbol: "ETH" }, up });
  // Nobody can join it: at the bell the stake goes back.
  const against = async (stake: string) => inbox.propose(String(id), ada, vaultCall(await agon.clash.open({ creator: vault, a: eth(true), b: eth(false), stake: xlmToStroops(stake), startTs: nextBoundary(JOIN_LEAD + 60), rounds: 1, invited: Keypair.random().publicKey() }), vault));
  const fight = await against("1");
  const opened = await inbox.sign(String(id), fight.id, ada, await sign(fight, passkey.at(SITE)), "test");
  expect(opened).toMatchObject({ status: "submitted", signers: [ada, third.publicKey()], summary: expect.stringMatching(/^Open a fight with \S+, 1 XLM each: ETH up against ETH down/) });
  console.log(`the vault opened a fight, one person and a bot, in ${opened.hash}`);
  // The vault held 3.75 XLM, so the bot follows one person for 2 XLM a day. This one and the last are more.
  const more = await against("1.5");
  expect(await inbox.sign(String(id), more.id, ada, await sign(more, passkey.at(SITE)), "test")).toMatchObject({ status: "collecting", signers: [ada], needsTwo: "More than 10% of the vault in one day: needs two people." });

  await founder.signOut(true);
  await expect(founder.say(general, { text: "?" })).rejects.toMatchObject({ code: "SIGN_IN" });
}, 2 * BOTH);
