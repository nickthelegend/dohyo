/** Limits people set for themselves: what counts, who is held to them, and what happens when they can't be read. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Address, Keypair, StrKey, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEPLOYED, DEPLOYMENT, TESTNET, playRefusal, type PlayLimits } from "@dohyo/sdk";
import { Relay } from "../../src/relay.ts";
import { openSocial } from "../../src/social/index.ts";
import { playsOf } from "../../src/social/play.ts";
import { ADA, BO, NIA, World } from "./harness.ts";

const XLM = 10_000_000n;
const HOUR = 3_600_000;
let w: World;
beforeEach(async () => void (w = await new World().start()));
afterEach(async () => {
  vi.useRealTimers();
  await w.stop();
});
const code = (c: string) => expect.objectContaining({ code: c });

type Arg = xdr.ScVal;
const who = (a: string): Arg => new Address(a).toScVal();
const amount = (n: bigint): Arg => nativeToScVal(n, { type: "i128" });
const num = (n: number): Arg => nativeToScVal(n, { type: "u64" });
const call = (contract: string, fn: string, args: Arg[]) => new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: fn, args });
const inv = (c: xdr.InvokeContractArgs, under: xdr.SorobanAuthorizedInvocation[] = []) => new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(c), subInvocations: under });
const signedBy = (a: string, root: xdr.SorobanAuthorizedInvocation) =>
  new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: Address.fromString(a).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: xdr.ScVal.scvVoid() })), rootInvocation: root });
const pays = (a: string, to: string, n: bigint) => inv(call(TESTNET.xlm, "transfer", [who(a), who(to), amount(n)]));
const func = xdr.HostFunction.hostFunctionTypeInvokeContract;
type Sent = [xdr.HostFunction, xdr.SorobanAuthorizationEntry[]];

/** The calls as the app sends them: the player signs the call and the transfer under it. */
const open = (a: string, stake = 2n * XLM): Sent => {
  const c = call(DEPLOYMENT.clash!, "open", [who(a), xdr.ScVal.scvVoid(), xdr.ScVal.scvVoid(), amount(stake), num(1), num(1), xdr.ScVal.scvVoid()]);
  return [func(c), [signedBy(a, inv(c, [pays(a, DEPLOYMENT.clash!, stake)]))]];
};
const plain = (contract: string, fn: string, args: Arg[], a: string, stake?: bigint): Sent => {
  const c = call(contract, fn, args);
  return [func(c), [signedBy(a, inv(c, stake === undefined ? [] : [pays(a, contract, stake)]))]];
};
const start = (s: Sent) => w.social.plays(...s);
const no = (s: Sent) => {
  const a = start(s);
  return "no" in a ? a.no : null;
};

test("a clash, a royale and a bet in a room count, and taking money out never does", () => {
  // A real one: squad 1's vault opening clash 5 on testnet, as its members signed it.
  const real = JSON.parse(readFileSync(new URL("../../../../packages/sdk/test/fixtures/squad-open-clash-auth.json", import.meta.url), "utf8")) as { vault: string; auth: string };
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(real.auth, "base64");
  const f = entry.rootInvocation.function;
  if (f.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("not a call");
  expect(playsOf(func(f.contractFn), [entry])).toEqual([{ who: real.vault, stake: 2n * XLM }]);

  const [clash, rooms, royale] = [DEPLOYMENT.clash!, DEPLOYMENT.rooms!, DEPLOYMENT.royale!];
  const plays = (s: Sent) => playsOf(...s).map((p) => [p.who, p.stake]);
  expect(plays(open(ADA))).toEqual([[ADA, 2n * XLM]]);
  expect(plays(plain(clash, "join", [num(9), who(ADA), xdr.ScVal.scvVoid()], ADA, 3n * XLM))).toEqual([[ADA, 3n * XLM]]);
  expect(plays(plain(royale, "join", [num(9), who(ADA)], ADA, XLM))).toEqual([[ADA, XLM]]);
  expect(plays(plain(royale, "create", [who(ADA), amount(XLM)], ADA, XLM))).toEqual([[ADA, XLM]]);
  expect(plays(plain(royale, "create", [who(ADA), amount(XLM)], ADA))).toEqual([]); // made it, isn't in it
  expect(plays(plain(rooms, "bet", [who(ADA), nativeToScVal(1, { type: "u32" }), num(1), xdr.ScVal.scvBool(true), amount(4n * XLM)], ADA))).toEqual([[ADA, 4n * XLM]]);

  for (const s of [
    plain(clash, "cancel", [num(9)], ADA), plain(clash, "settle", [num(9)], ADA), plain(royale, "cancel", [num(9)], ADA), plain(royale, "advance", [num(9)], ADA), plain(rooms, "settle", [num(1), num(1)], ADA),
    plain(rooms, "withdraw", [who(ADA), amount(XLM)], ADA), plain(rooms, "deposit", [who(ADA), amount(XLM)], ADA, XLM), plain(TESTNET.xlm, "transfer", [who(ADA), who(BO), amount(XLM)], ADA), plain(DEPLOYMENT.squads!, "join", [num(1), who(ADA)], ADA),
  ])
    expect(plays(s)).toEqual([]);

  // Not hidden inside the account's own execute(), nor by signing the transfer apart from the call.
  const inside = call(ADA, "execute", [who(clash), xdr.ScVal.scvSymbol("open"), xdr.ScVal.scvVec([who(ADA), xdr.ScVal.scvVoid(), xdr.ScVal.scvVoid(), amount(5n * XLM)])]);
  expect(plays([func(inside), [signedBy(ADA, inv(inside))]])).toEqual([[ADA, 5n * XLM]]);
  const join = call(clash, "join", [num(9), who(ADA), xdr.ScVal.scvVoid()]);
  expect(plays([func(join), [signedBy(ADA, inv(join)), signedBy(ADA, pays(ADA, clash, 7n * XLM))]])).toEqual([[ADA, 7n * XLM]]);
});

test("only the fight a call starts itself counts, not what lies beside it for somebody else", async () => {
  const theirs = call(DEPLOYMENT.clash!, "open", [who(BO), xdr.ScVal.scvVoid(), xdr.ScVal.scvVoid(), amount(9n * XLM), num(1), num(1), xdr.ScVal.scvVoid()]);
  // Testnet ignores an entry that the call doesn't need, so anybody can add one that Bo never signed.
  const beside = signedBy(BO, inv(theirs, [pays(BO, DEPLOYMENT.clash!, 9n * XLM), pays(ADA, DEPLOYMENT.clash!, 9n * XLM)]));
  const [f, auth] = open(ADA);
  const send = plain(TESTNET.xlm, "transfer", [who(ADA), who(BO), amount(XLM)], ADA);
  expect(playsOf(f, [beside, ...auth])).toEqual([{ who: ADA, stake: 2n * XLM }]);
  expect(playsOf(send[0], [beside, ...send[1]])).toEqual([]);
  const join = plain(DEPLOYMENT.clash!, "join", [num(9), who(ADA), xdr.ScVal.scvVoid()], ADA, 3n * XLM);
  expect(playsOf(join[0], [beside, ...join[1]])).toEqual([{ who: ADA, stake: 3n * XLM }]);

  const bo = await w.enter(BO);
  await bo.client.act("play.limits", { fights: 1 });
  for (let i = 0; i < 3; i++) expect(no([f, [beside, ...auth]])).toBeNull();
  expect((await bo.client.limits()).fights.today).toBe(0);
  expect(no(open(BO))).toBeNull(); // Bo's one fight is still there

  // Nor does the house take Bo for a player: it is told only whose fight the call is.
  const relay = new Relay(Keypair.random(), new rpc.Server("http://127.0.0.1:9", { allowHttp: true }), { now: async () => -1_000, start: async () => 1 });
  const met: string[] = [];
  relay.onPlayer = (a) => met.push(a);
  for (const [g, entries] of [[f, auth], send] as Sent[]) await relay.handle({ func: g.toXDR("base64"), auth: [beside, ...entries].map((e) => e.toXDR("base64")) }, "1.1.1.1");
  expect(met).toEqual([ADA]);
}, 60_000);

test.each(["live", "quick"] as const)("a %s bout counts like a fight, and taking it back or finishing it doesn't", (which) => {
  const id = "CADF24FD7PDWGLKSGPVQE2GOIDC3E7CLFEMJEOR6DAZT4CXD5SXXMJE2";
  const n = nativeToScVal(3, { type: "u32" });
  const coin = xdr.ScVal.scvSymbol("BTC");
  const calls = () => [plain(id, "open", [who(ADA), coin, amount(3n * XLM)], ADA, 3n * XLM), plain(id, "join", [who(BO), n, who(ADA), coin], ADA, 2n * XLM), plain(id, "take_back", [who(ADA)], ADA), plain(id, "finish", [who(BO), n], ADA)]
    .map((s) => playsOf(...s).map((p) => [p.who, p.stake]));
  const had = DEPLOYED[which];
  try {
    DEPLOYED[which] = id;
    expect(calls()).toEqual([[[ADA, 3n * XLM]], [[ADA, 2n * XLM]], [], []]);
  } finally {
    DEPLOYED[which] = had;
  }
});

test("above the most fights or test XLM a day the relay won't start one, in any browser of the account", async () => {
  const [ada, again] = [await w.enter(ADA), await w.enter(ADA)];
  await expect(w.visitor().limits()).rejects.toEqual(code("SIGN_IN"));
  expect(await ada.client.limits()).toMatchObject({ fights: { most: null, today: 0, next: null }, xlm: { most: null, today: "0", next: null }, breakUntil: null });
  expect(no(open(ADA))).toBeNull(); // counted, also before there is a limit
  expect(await ada.client.act("play.limits", { fights: 3, xlm: String(9n * XLM) })).toMatchObject({ fights: { most: 3, today: 1 }, xlm: { most: "90000000", today: "20000000" } });
  expect(no(open(ADA, 8n * XLM))).toBe("This app won't start that fight today. It would make 10 XLM, and you set 9 a day as your most. It resets at 00:00 UTC.");
  expect(no(open(ADA))).toBeNull();
  // The last one, asked for twice at the same moment: one gets it.
  expect([open(ADA), open(ADA)].map(no)).toEqual([null, "This app won't start more fights today. You set 3 a day as your most. It resets at 00:00 UTC."]);
  expect(await again.client.limits()).toMatchObject({ fights: { most: 3, today: 3 }, xlm: { today: "60000000" } });
  // A second browser can't raise it either, and other people play on.
  expect((await again.client.act("play.limits", { fights: 50 })).fights).toMatchObject({ most: 3, next: { most: 50 } });
  expect(no(open(ADA))).toContain("won't start more fights today");
  expect(no(open(BO))).toBeNull();
  for (const bad of [{ fights: -1 }, { fights: 1.5 }, { fights: 1_001 }, { xlm: "1.5" }, { xlm: 5 }, { xlm: "-1" }, {}, { fights: 1, who: BO }]) await expect(ada.client.act("play.limits", bad as never)).rejects.toEqual(code("BAD_INPUT"));
});

test("stricter counts at once, looser after 24 hours, and a new day starts at midnight UTC", async () => {
  const ada = await w.enter(ADA);
  const noon = Math.floor(Date.now() / (24 * HOUR)) * 24 * HOUR + 12 * HOUR;
  const at = (ms: number) => vi.setSystemTime(ms);
  vi.useFakeTimers({ toFake: ["Date"] });
  at(noon);
  ada.client.session = { ...ada.client.session!, tokenExpiresAt: 0 };
  await ada.client.act("play.limits", { fights: 1, xlm: String(10n * XLM) });
  expect([no(open(ADA)), no(open(ADA))]).toEqual([null, expect.stringContaining("You set 1 a day")]);

  expect((await ada.client.act("play.limits", { fights: 2 })).fights).toEqual({ most: 1, today: 1, next: { most: 2, at: noon + 24 * HOUR } });
  at(noon + HOUR);
  // Asking again starts the day again. No limit at all is looser than any.
  expect((await ada.client.act("play.limits", { fights: null })).fights.next).toEqual({ most: null, at: noon + 25 * HOUR });
  at(noon + 12 * HOUR + 1); // the next day
  expect([no(open(ADA)), no(open(ADA))]).toEqual([null, expect.stringContaining("You set 1 a day")]);
  at(noon + 25 * HOUR - 1);
  expect(no(open(ADA))).not.toBeNull();
  at(noon + 25 * HOUR);
  expect([no(open(ADA)), no(open(ADA))]).toEqual([null, null]);
  expect(await ada.client.limits()).toMatchObject({ fights: { most: null, today: 3, next: null }, xlm: { most: "100000000", today: "60000000" } });

  // A stricter one takes back a looser one that was waiting.
  await ada.client.act("play.limits", { xlm: String(20n * XLM) });
  expect((await ada.client.act("play.limits", { xlm: String(8n * XLM) })).xlm).toEqual({ most: "80000000", today: "60000000", next: null });
  expect([no(open(ADA)), no(open(ADA))]).toEqual([null, expect.stringContaining("It would make 10 XLM")]);
}, 20_000);

test("a break stops new fights and nothing else, and ends early only after 24 hours", async () => {
  const ada = await w.enter(ADA);
  const t0 = Date.now();
  vi.useFakeTimers({ toFake: ["Date"], now: t0 });
  for (const bad of [2, 365, -1, "7", undefined]) await expect(ada.client.act("play.break", { days: bad as number })).rejects.toEqual(code("BAD_INPUT"));
  expect((await ada.client.act("play.break", { days: 7 })).breakUntil).toBe(t0 + 7 * 24 * HOUR);
  expect(no(open(ADA))).toMatch(/^You're on a break\. This app won't start more fights until \d+ \w+,? \d\d:\d\d UTC\.$/);
  expect((await ada.client.act("play.break", { days: 1 })).breakUntil).toBe(t0 + 7 * 24 * HOUR); // no way to shorten it
  for (const s of [plain(DEPLOYMENT.clash!, "cancel", [num(9)], ADA), plain(DEPLOYMENT.clash!, "settle", [num(9)], ADA), plain(DEPLOYMENT.rooms!, "withdraw", [who(ADA), amount(XLM)], ADA), plain(TESTNET.xlm, "transfer", [who(ADA), who(BO), amount(XLM)], ADA)]) expect(no(s)).toBeNull();
  expect((await ada.client.act("play.break", { days: 0 })).breakUntil).toBe(t0 + 24 * HOUR);
  vi.setSystemTime(t0 + 23 * HOUR);
  expect((await ada.client.act("play.break", { days: 0 })).breakUntil).toBe(t0 + 24 * HOUR);
  expect(no(open(ADA))).not.toBeNull();
  vi.setSystemTime(t0 + 24 * HOUR);
  expect(no(open(ADA))).toBeNull();
  expect((await ada.client.limits()).breakUntil).toBeNull();
}, 20_000);

test("a count is given back only when the call surely failed", async () => {
  const ada = await w.enter(ADA);
  await ada.client.act("play.limits", { fights: 1 });
  const today = async () => (await ada.client.limits()).fights.today;
  // The relay itself, with nothing listening where testnet should be: the call can't have gone out.
  let now = -1_000; // these fights have their bell at second 1
  const relay = new Relay(Keypair.random(), new rpc.Server("http://127.0.0.1:9", { allowHttp: true }), { now: async () => now, start: async () => 1 });
  relay.plays = (f, a) => w.social.plays(f, a);
  const [f, auth] = open(ADA);
  const sent = { func: f.toXDR("base64"), auth: auth.map((a) => a.toXDR("base64")) };
  now = 0;
  expect(await relay.handle(sent, "1.1.1.1")).toMatchObject({ code: "BELL_TOO_CLOSE" });
  expect(await today()).toBe(0); // refused for something else, so it never counted
  now = -1_000;
  expect(await relay.handle(sent, "1.1.1.1")).toMatchObject({ success: false, code: "ONCHAIN_FAILED" });
  expect(await today()).toBe(0);

  const a = start(open(ADA));
  if ("no" in a) throw new Error(a.no);
  a.unsure("ab".repeat(32));
  expect(await relay.handle(sent, "1.1.1.1")).toEqual({ success: false, code: "PLAY_LIMIT", error: expect.stringContaining("won't start more fights today") });
  const { play } = w.social.x;
  await play.check(async () => "unknown");
  expect(await today()).toBe(1);
  await play.check(async () => "landed");
  await play.check(async () => "failed"); // it isn't asked about any more
  expect(await today()).toBe(1);

  await ada.client.act("play.limits", { fights: 0 });
  w.db.run("DELETE FROM plays");
  expect(no(open(ADA))).toContain("You set 0 a day");
  const b = start(open(BO));
  if ("no" in b) throw new Error(b.no);
  b.unsure("cd".repeat(32));
  await play.check(async () => "failed");
  expect(w.db.get("SELECT COUNT(*) AS n FROM plays")).toEqual({ n: 0 });
}, 60_000);

test("limits outlast a restart, and hold for whoever set them when the database can't be read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agon-play-"));
  const file = join(dir, "social.db");
  const other = await new World({ file }).start();
  const [ada, bo, nia] = [await other.enter(ADA), await other.enter(BO), await other.enter(NIA)];
  await ada.client.act("play.limits", { fights: 1 });
  await bo.client.act("play.break", { days: 1 });
  await nia.client.act("play.limits", { fights: 1 });
  expect("no" in other.social.plays(...open(ADA))).toBe(false);
  await other.stop();

  const after = await new World({ file }).start();
  const said = (s: { plays: (typeof other.social)["plays"] }, a: string) => {
    const r = s.plays(...open(a));
    return "no" in r ? r.no : null;
  };
  expect(said(after.social, ADA)).toContain("won't start more fights today");
  expect(said(after.social, BO)).toContain("You're on a break");
  expect(said(after.social, NIA)).toBeNull();

  // It breaks while the server runs.
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  after.db.raw.exec("DROP TABLE plays");
  const cant = "You set a play limit, and this app can't check it right now. So it won't start a fight for you until it can. Your XLM is where it was.";
  const stranger = StrKey.encodeContract(Buffer.alloc(32, 7));
  expect([ADA, BO, stranger].map((a) => said(after.social, a))).toEqual([cant, cant, null]);
  await after.stop();

  // It can't even be opened.
  for (const f of [`${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
  writeFileSync(file, "this is no database, however long it is. ".repeat(200));
  const closed = openSocial({ db: file, secrets: w.secrets, chain: false });
  expect([ADA, BO, stranger].map((a) => said(closed, a))).toEqual([cant, cant, null]);
  // And nothing says who set a limit: nobody is refused, and the log says so.
  rmSync(join(dir, "play-limits.json"));
  const blind = openSocial({ db: file, secrets: w.secrets, chain: false });
  expect(said(blind, ADA)).toBeNull();
  expect(errors.mock.calls.flat().join("\n")).toContain("PLAY LIMITS ARE OFF");
  errors.mockRestore();
}, 20_000);

test("the app says it in the player's own time", () => {
  const l: PlayLimits = { fights: { most: 5, today: 5, next: null }, xlm: { most: null, today: "0", next: null }, breakUntil: null, dayEnds: Date.UTC(2026, 11, 24) };
  expect(playRefusal(l, XLM, "Asia/Kolkata")).toBe("This app won't start more fights today. You set 5 a day as your most. It resets at 05:30.");
  expect(playRefusal({ ...l, breakUntil: Date.UTC(2026, 11, 24, 10) }, XLM, "Asia/Kolkata")).toMatch(/until 24 Dec,? 15:30\.$/);
  expect(playRefusal({ ...l, fights: { ...l.fights, today: 4 } }, XLM)).toBeNull();
});
