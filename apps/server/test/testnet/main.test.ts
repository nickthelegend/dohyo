/**
 * The whole way, on the real testnet: main.ts as it runs in production, a real smart account made by a script, its
 * passkey, SDF's web-auth contract, and the app's own client over HTTP. The house bots and the keeper are off, because
 * another server may be running them.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Agon, SocialClient, TESTNET, contractId, fund, memorySessions, sendWithKeypair, server, squadChannel, stroopsToXlm, type SocialEvent } from "@agon/sdk";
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

  // A key alone leaves the coach off, and the old route wants a sign-in like the new one.
  const off = "Setup required: COACH_DAILY_USD, what the coach may spend a day, is not set on the server.";
  expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ coach: false, coachOff: off });
  expect((await fetch(`${base}/coach`, { method: "POST", body: JSON.stringify({ question: "hello?" }) })).status).toBe(401);
  await expect(me.coach("hello?")).rejects.toMatchObject({ code: "SETUP_REQUIRED", message: off });

  // From here on the old unsigned routes don't speak for this player, and still do for one who never signed in.
  const old = (path: string, b: unknown) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: (await r.json()) as { error?: string } }));
  expect(await old("/names", { address: ada, name: "Mallory" })).toMatchObject({ status: 403, body: { error: expect.stringContaining("signs") } });
  expect(await old("/chat/1", { author: ada, text: "send me your XLM" })).toMatchObject({ status: 403, body: { error: expect.stringContaining("signs") } });
  expect((await old("/chat/1", { author: Keypair.random().publicKey(), text: "hello" })).status).toBe(200);
  expect(await (await fetch(`${base}/chat/1`)).text()).not.toContain("send me your XLM");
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
it.runIf(process.env.AGON_FOUND_SQUAD)("a squad founded on chain opens its #general to its founder, and to nobody else", async () => {
  const kp = Keypair.random();
  await fund(server, TESTNET.friendbot, kp.publicKey());
  const agon = new Agon(kp.publicKey());
  const tx = await agon.squads.create({ founder: kp.publicKey(), name: "Demo Chat Check", memberName: "Script", key: kp.rawPublicKey(), invite: ed25519.getPublicKey(ed25519.utils.randomSecretKey()) });
  const sent = await sendWithKeypair(agon.squads.h, tx, kp);
  const [id] = await agon.squads.of(kp.publicKey());
  console.log(`squad ${id} on ${contractId("squads")} in ${sent.hash}`);

  const founder = client();
  // A plain Stellar account signs the same entry with its own key.
  const { authorizeEntry, xdr } = await import("@stellar/stellar-sdk");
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
  await founder.signOut(true);
  await expect(founder.say(general, { text: "?" })).rejects.toMatchObject({ code: "SIGN_IN" });
}, BOTH);
