/**
 * Rehearses a change of contracts on testnet, with addresses of its own (deployments/rehearsal.json): real Reflector
 * prices, real bells, real passkey signatures, and this app's own server built for the old set, for the new one, and for
 * the old one again. What is open when the change comes has to end where it began, and everybody gets their XLM.
 *
 *   pnpm build:contracts && pnpm rehearse:deploy      once
 *   pnpm rehearse                                     about 40 minutes
 *
 * Every step is written to deployments/rehearsal-proof.json with its transaction. A step that doesn't hold ends the run.
 * What it can't show is the end of a week: that needs the clock moved, which the contract tests do
 * (contracts/season/src/test/moved.rs).
 *
 * Run it in a checkout of its own: it builds the SDK for the rehearsal's contracts. To see old links in a browser
 * afterwards, start the app there on either set with DOHYO_DEPLOYMENT=rehearsal.
 */
import "../packages/sdk/src/old-names.ts";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Address, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import {
  Agon, ClashApi, DEPLOYED, INCLUSION_FEE, JOIN_LEAD, RoomsApi, SocialClient, TESTNET, contractFor, credentialAddress, currentSet, fund, fundFromFriendbot, hostCall, inviteMessage, market,
  memorySessions, nextBoundary, seasonFor, server, statusOf, stroopsToXlm, vaultCall, xlmBalance, xlmToStroops, type Deployed, type GameSet, type Side, type Tx,
} from "../packages/sdk/dist/index.js";
import { ScriptPasskey, makeAccount } from "../apps/server/test/testnet/script-account.ts";
import { DEPLOYMENTS, OUT, deploymentSource } from "../scripts/write-deployment.ts";

if (!DEPLOYMENTS.endsWith("/rehearsal.json")) throw new Error("Run it with pnpm rehearse, so that it can't touch the live game's file.");
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const LIVE = process.env.REHEARSAL_DATA ?? `${ROOT}.agon/rehearsal/`;
const PORT = Number(process.env.DOHYO_SERVER_PORT ?? 5291);
const API = `http://localhost:${PORT}/api`;
const SITE = `http://localhost:${PORT}`;
const PROOF = fileURLToPath(new URL("../deployments/rehearsal-proof.json", import.meta.url));
mkdirSync(LIVE, { recursive: true });

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now() / 1000;
const clock = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 19);
const until = async <T>(what: string, ms: number, fn: () => Promise<T | false | null | undefined>): Promise<T> => {
  let last = "";
  for (const end = Date.now() + ms; Date.now() < end; await wait(3_000)) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = (e as Error).message;
    }
  }
  throw new Error(`waited ${ms / 1000} s for ${what}${last ? `: ${last}` : ""}`);
};
function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`It doesn't hold: ${what}`);
}

/** The deployment file as it is now, in this process too. The server has its own copy, built in. */
function reload() {
  const text = deploymentSource();
  Object.assign(DEPLOYED, JSON.parse(text.slice(text.indexOf("= {") + 2).replace(/;\s*$/, "")) as Deployed);
}
reload();
const [OLD, NEW] = [DEPLOYED.sets.old, DEPLOYED.sets.new];

const steps: { at: string; what: string; hash?: string; failed?: true }[] = [];
const note = (what: string, hash?: string, failed?: true) => {
  steps.push({ at: new Date().toISOString(), what, ...(hash && { hash }), ...(failed && { failed }) });
  console.log(`${clock(now())}  ${what}${hash ? `\n          ${hash}` : ""}`);
  writeFileSync(PROOF, JSON.stringify({ note: "What e2e/rehearsal.ts did on testnet with the contracts in rehearsal.json. Script accounts, no players.", old: OLD, new: NEW, steps }, null, 2) + "\n");
};

// ---------- the server ----------
let app: ChildProcess | undefined;
let up: Promise<void> = Promise.resolve();
const ended = (p: ChildProcess) => p.exitCode !== null || p.signalCode !== null;
async function start() {
  // The contracts are built into the SDK, so its copy is written first, or the server would run on the live ones.
  writeFileSync(OUT, deploymentSource());
  // The pages aren't needed: everything here goes through the server's API.
  const sdk = spawnSync("pnpm", ["--filter", "@dohyo/sdk", "run", "build"], { cwd: ROOT, encoding: "utf8" });
  if (sdk.status !== 0) throw new Error(`the SDK doesn't build: ${sdk.stdout.slice(-400)}`);
  const built = readFileSync(`${ROOT}packages/sdk/dist/deployment.js`, "utf8");
  check([OLD, NEW].every((s) => built.includes(s.clash)), "the server is built for the rehearsal's contracts");
  up = boot();
  await up;
}
async function boot() {
  const out = createWriteStream(`${LIVE}server.log`, { flags: "a" });
  const env = { ...process.env, DOHYO_SERVER_PORT: String(PORT), DOHYO_DATA: `${LIVE}agon.json`, DOHYO_KEYS: `${LIVE}keys.json`, COACH_DAILY_USD: "" };
  const me = (app = spawn(process.execPath, ["--import", "tsx", "apps/server/src/main.ts"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] }));
  me.stdout!.pipe(out);
  me.stderr!.pipe(out);
  // A machine short of memory may stop the server. Then it comes back with its files, as it would anywhere.
  me.once("exit", (code, signal) => {
    if (app !== me) return;
    note(`The server was stopped from outside (${signal ?? code}). It starts again with its files.`);
    up = boot();
    up.catch(() => undefined);
  });
  await until("the server and its bots", 240_000, async () => {
    const h = (await (await fetch(`${API}/health`)).json()) as { starting: string | null; house: { ready: boolean } };
    return !h.starting && h.house.ready;
  });
}
async function stop() {
  const it = app;
  app = undefined;
  if (!it || ended(it)) return;
  const gone = new Promise((ok) => it.once("exit", ok));
  it.kill("SIGTERM");
  await gone;
}
/** Asks the server, and once more if it went away meanwhile. A signed call can't land twice, and a vote counts a person once. */
async function asked<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!/fetch failed|isn't answering|terminated|socket/.test((e as Error).message)) throw e;
    await wait(3_000);
    await up;
    return fn();
  }
}
/** The script everybody uses, and what it said. */
function change(to: string): { ok: boolean; said: string } {
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/switch-contracts.ts", to], { cwd: ROOT, env: process.env, encoding: "utf8" });
  return { ok: r.status === 0, said: (r.stdout + r.stderr).split("\n").find((l) => /^(Error: Nothing was changed|From )/.test(l))?.replace(/^Error: /, "") ?? r.stderr.slice(-400) };
}
async function switchTo(name: string) {
  await until(`the way to "${name}" to be clear`, 900_000, async () => {
    const r = change(name);
    if (!r.ok) throw new Error(r.said);
    note(r.said);
    return true;
  });
  await stop();
  reload();
  await start();
  note(`The server runs on "${name}" now, with its files from before.`);
}

// ---------- players ----------
class Player {
  readonly key = new ScriptPasskey();
  address = "";
  readonly social = new SocialClient({ server: API, sessions: memorySessions(), origin: SITE });
  constructor(readonly name: string) {}
  async join() {
    this.address = (await makeAccount(this.key)).address;
    await fundFromFriendbot(this.address);
    await this.social.signIn(this.address, this.key.signEntry(SITE));
  }
  /** Signs with the passkey and sends through the relay, as the app does. */
  async ask(tx: Tx<unknown>): Promise<{ success: boolean; code?: string; error?: string; data?: { hash: string } }> {
    const call = hostCall(tx.built as Transaction);
    const valid = (await server.getLatestLedger()).sequence + 60;
    const mine = (a: string) => credentialAddress(xdr.SorobanAuthorizationEntry.fromXDR(a, "base64")) === this.address;
    const auth = await Promise.all(call.auth.map((a) => (mine(a) ? this.sign(a, valid) : a)));
    return asked(async () => (await (await fetch(`${API}/relay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ func: call.func, auth }) })).json()) as never);
  }
  /** One rule for the call and everything it calls in turn. */
  private sign(auth: string, expiration: number) {
    const count = (i: xdr.SorobanAuthorizedInvocation): number => 1 + i.subInvocations.reduce((n, s) => n + count(s), 0);
    const contextRuleIds = Array(count(xdr.SorobanAuthorizationEntry.fromXDR(auth, "base64").rootInvocation)).fill(0) as number[];
    return signAuthEntryWithSigners(auth, [this.key.at(SITE)], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds, expiration });
  }
  async send(what: string, tx: Tx<unknown>) {
    const r = await this.ask(tx);
    check(r.success, `${what}: ${r.code} ${r.error}`);
    note(what, r.data!.hash);
    return r.data!.hash;
  }
}
interface Vote { id: string; auth: string; status: string; signers: string[]; error?: string; hash?: string; needsTwo?: string; contextRuleIds: number[]; expiration: number }
const side = (symbol: string, up: boolean): Side => ({ market: { feed: market(symbol).feed, symbol }, up });
const xlm = (n: number) => xlmToStroops(n);
const newest = async (api: ClashApi, creator: string) => (await api.list()).find((c) => c.creator === creator)!.id;
const [ada, bo] = [new Player("Ada"), new Player("Bo")];

/** A squad of Ada, Bo and a house bot, with 10 XLM in its vault. It is on the live squads contract, as any test squad. */
async function squad() {
  const invite = ed25519.utils.randomSecretKey();
  const agon = new Agon();
  const passkey = (p: Player) => Buffer.concat([p.key.publicKey, p.key.credential]);
  await ada.send("Ada founds a squad", await agon.squads.create({ founder: ada.address, name: "Demo Rehearsal", memberName: "Ada", key: passkey(ada), invite: ed25519.getPublicKey(invite) }));
  const [id] = await agon.squads.of(ada.address);
  const pass = (who: string) => ed25519.sign(inviteMessage(id, who), invite);
  await bo.send(`Bo takes a seat in squad #${id}`, await agon.squads.join({ id, who: bo.address, name: "Bo", key: passkey(bo), pass: pass(bo.address) }));
  const { bots } = (await (await fetch(`${API}/house`)).json()) as { bots: { address: string; name: string }[] };
  const passes = Object.fromEntries(bots.map((b) => [b.address, Buffer.from(pass(b.address)).toString("hex")]));
  const r = await fetch(`${API}/house/squad/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passes }) });
  check(r.ok, `a bot takes the third seat: ${await r.text()}`);
  const vault = await until("the vault", 60_000, async () => (await agon.squads.get(id)).vault);
  const pay = await transfer(ada.address, vault, 10);
  await ada.send("Ada puts 10 XLM in the vault", pay as never);
  return { id: String(id), vault };
}
/** XLM from a contract account, simulated and ready to sign. */
async function transfer(from: string, to: string, n: number) {
  const op = Operation.invokeContractFunction({ contract: TESTNET.xlm, function: "transfer", args: [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(xlm(n), { type: "i128" })] });
  const tx = new TransactionBuilder(await server.getAccount(TESTNET.readAccount), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return { built: rpc.assembleTransaction(tx, sim).build() };
}
const votes = {
  propose: (p: Player, id: string, call: ReturnType<typeof vaultCall>) => asked(() => p.social.game<Vote>("POST", `/squads/${id}/proposals`, call as never)),
  get: (p: Player, id: string, vote: string) => asked(() => p.social.game<Vote>("GET", `/squads/${id}/proposals/${vote}`)),
  async sign(p: Player, id: string, v: Vote) {
    const auth = await signAuthEntryWithSigners(v.auth, [p.key.at(SITE)], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: v.contextRuleIds, expiration: v.expiration });
    return asked(() => p.social.game<Vote>("POST", `/squads/${id}/proposals/${v.id}`, { auth } as never));
  },
};

/** Sends an open that was fine when it was simulated and is 3:50 before the bell when it lands: past the relay, by a plain account. */
async function late(set: GameSet) {
  const kp = Keypair.random();
  await fund(server, TESTNET.friendbot, kp.publicKey());
  const api = new ClashApi(kp.publicKey(), set);
  const bell = nextBoundary(JOIN_LEAD + 45);
  const open = () => api.open({ creator: kp.publicKey(), a: side("ETH", true), b: side("ETH", false), stake: xlm(1), startTs: bell, rounds: 1 });
  await wait(Math.max(0, (bell - JOIN_LEAD - 20 - now()) * 1000));
  const tx = (await open()).built as Transaction;
  tx.sign(kp);
  await wait((bell - 231 - now()) * 1000);
  const said = await open().then(() => "", (e: { name_?: string }) => e.name_ ?? String(e));
  const sent = await server.sendTransaction(tx);
  check(sent.status === "PENDING", `the late open was taken in by the network: ${sent.status}`);
  const got = await until("the late open's fate", 60_000, async () => {
    const r = await server.getTransaction(sent.hash);
    return r.status !== rpc.Api.GetTransactionStatus.NOT_FOUND && r;
  });
  return { hash: sent.hash, status: got.status, said, left: bell - Number((got as { createdAt?: number }).createdAt ?? 0), bell };
}

const fate = async (kind: "clash" | "royale", id: bigint) => {
  const x = await new Agon()[kind].get(id);
  return { status: statusOf(x.status), winner: x.winner ?? null };
};
async function over(kind: "clash" | "royale", id: bigint, ms: number) {
  return until(`${kind} #${id} to end`, ms, async () => {
    const f = await fate(kind, id);
    return ["Settled", "Refunded", "Finished", "Cancelled"].includes(f.status) && f;
  });
}
const names = () => new Map([[ada.address, "Ada"], [bo.address, "Bo"]]);
const who = (a: string | null) => (a ? (names().get(a) ?? "a bot") : "nobody, both got their stake back");

async function main() {
  if (currentSet() !== OLD) check(change("old").ok, "the rehearsal begins on the old contracts");
  reload();
  await start();
  note(`Rehearsal on testnet: old Clash ${OLD.clash}, new Clash ${NEW.clash}`);
  await Promise.all([ada.join(), bo.join()]);
  note(`Two accounts with a passkey each: Ada ${ada.address}, Bo ${bo.address}`);
  const { id: sq, vault } = await squad();

  // ---------- open before the change ----------
  const [oldClash, newClash] = [new ClashApi(undefined, OLD), new ClashApi(undefined, NEW)];
  const [oldRooms, newRooms] = [new RoomsApi(undefined, OLD), new RoomsApi(undefined, NEW)];
  const agon = new Agon();
  const B = nextBoundary(JOIN_LEAD + 200);
  await ada.send(`Ada opens a fight on the old contract, bell ${clock(B)}`, await agon.clash.open({ creator: ada.address, a: side("ETH", true), b: side("ETH", false), stake: xlm(5), startTs: B, rounds: 1, invited: bo.address }));
  const X = await newest(oldClash, ada.address);
  await bo.send(`Bo joins fight #${X}`, await agon.clash.join(X, bo.address, side("ETH", false)));
  await Promise.all([ada.send("Ada puts 10 XLM in the old Rooms", await agon.rooms.deposit(ada.address, xlm(10))), bo.send("Bo puts 10 XLM in the old Rooms", await agon.rooms.deposit(bo.address, xlm(10)))]);
  await Promise.all([ada.send(`Ada bets 3 XLM on up in room 1, bell ${clock(B)}`, await agon.rooms.bet(ada.address, 1, B, true, xlm(3))), bo.send("Bo bets 2 XLM on down in the same round", await agon.rooms.bet(bo.address, 1, B, false, xlm(2)))]);
  const pool = ["XLM", "BTC", "ETH"].map((s) => ({ feed: market(s).feed, symbol: s }));
  // Asked beforehand, or the bots may take every seat before Bo gets there. They fill what is left just before it closes.
  const R = BigInt((await agon.royale.list())[0]?.id ?? 0) + 1n;
  check((await fetch(`${API}/house/hold/royale/${R}`, { method: "POST" })).ok, "the bots leave a seat for Bo");
  await ada.send(`Ada hosts a royale for three, bell ${clock(B + 300)}`, await agon.royale.create({ creator: ada.address, stake: xlm(2), startTs: B + 300, maxPlayers: 3, pool, pick: 0 }));
  check((await agon.royale.get(R)).creator === ada.address, `royale #${R} is Ada's`);
  await bo.send(`Bo picks in royale #${R}`, await agon.royale.join(R, bo.address, 1));
  // Two fights that still wait for their opponent when the change comes.
  const later = B + 1_500;
  await bo.send(`Bo opens a fight for the squad, 3 XLM, bell ${clock(later)}`, await agon.clash.open({ creator: bo.address, a: side("BTC", true), b: side("BTC", false), stake: xlm(3), startTs: later, rounds: 1, invited: vault }));
  const Z = await newest(oldClash, bo.address);
  await ada.send(`Ada opens a fight for Bo, bell ${clock(later)}`, await agon.clash.open({ creator: ada.address, a: side("XLM", true), b: side("XLM", false), stake: xlm(2), startTs: later, rounds: 1, invited: bo.address }));
  const Y = await newest(oldClash, ada.address);

  // Three votes, each with one of the two signatures it needs.
  const [into, pay, opens] = [
    await votes.propose(ada, sq, vaultCall(await agon.clash.join(Z, vault, side("BTC", false)), vault)),
    await votes.propose(ada, sq, vaultCall((await transfer(vault, bo.address, 1)) as never, vault)),
    await votes.propose(ada, sq, vaultCall(await agon.clash.open({ creator: vault, a: side("ETH", true), stake: xlm(3), startTs: later, rounds: 1 }), vault)),
  ];
  for (const v of [into, pay, opens]) {
    const s = await votes.sign(ada, sq, v);
    check(s.status === "collecting" && s.signers.length === 1, `a vote waits for the second person: ${s.status} ${s.signers.length}`);
  }
  note(`Three votes of squad #${sq} wait for Bo: joining #${Z}, 1 XLM for Bo, and opening a new fight`);

  // ---------- the change ----------
  const early = change("new");
  check(!early.ok && /has bet/.test(early.said), `nobody changes contracts over an open bet: ${early.said}`);
  note(`Before the bell the script refuses: ${early.said}`);
  await wait((B + 5 - now()) * 1000);
  const oldOpen = await agon.clash.open({ creator: ada.address, a: side("ETH", true), stake: xlm(1), startTs: B + 1_200, rounds: 1 });
  const oldPut = await agon.rooms.deposit(ada.address, xlm(1));
  await switchTo("new");
  check(currentSet().clash === NEW.clash && contractFor("clash", X) === OLD.clash && contractFor("clash", 1000) === NEW.clash, "numbers find their contract");

  // ---------- what a page from before the change can do ----------
  for (const [what, tx] of [["open a fight", oldOpen], ["put XLM in the old Rooms", oldPut]] as const) {
    const r = await ada.ask(tx);
    check(!r.success && r.code === "OLD_CONTRACT", `an old page can't ${what}: ${JSON.stringify(r)}`);
  }
  note("A page from before the change can't open a fight or fill the old Rooms any more. It is told to reload.");

  // ---------- the votes ----------
  const ended = await votes.get(bo, sq, opens.id);
  check(ended.status === "failed" && /moved to new contracts/.test(ended.error ?? ""), `the vote to open ended in words: ${ended.status} ${ended.error}`);
  note(`The vote to open a fight ended: "${ended.error}"`);
  const paid = await votes.sign(bo, sq, await votes.get(bo, sq, pay.id));
  check(paid.status === "submitted", `the payment went out after the second signature: ${paid.status} ${paid.error}`);
  note("Bo signs the payment after the change, and the vault pays", paid.hash);
  const joined = await votes.sign(bo, sq, await votes.get(bo, sq, into.id));
  check(joined.status === "submitted", `the vault joined the old fight: ${joined.status} ${joined.error}`);
  note(`Bo signs the other one after the change, and the vault joins #${Z} on the old contract`, joined.hash);
  await bo.send(`Bo joins #${Y} on the old contract after the change`, await new Agon().clash.join(Y, bo.address, side("XLM", false)));

  // ---------- new things are on the new contracts ----------
  const fresh = new Agon();
  const N = nextBoundary(JOIN_LEAD + 100);
  await ada.send(`Ada opens a fight, bell ${clock(N)}`, await fresh.clash.open({ creator: ada.address, a: side("SOL", true), b: side("SOL", false), stake: xlm(2), startTs: N, rounds: 1, invited: bo.address }));
  const F = await newest(newClash, ada.address);
  check(F >= 1000n, `it has a number of the new contract: ${F}`);
  await bo.send(`Bo joins #${F} on the new contract`, await fresh.clash.join(F, bo.address, side("SOL", false)));
  await ada.send("Ada puts 5 XLM in the new Rooms", await fresh.rooms.deposit(ada.address, xlm(5)));
  await ada.send(`Ada bets 1 XLM in room 1, bell ${clock(N)}`, await fresh.rooms.bet(ada.address, 1, N, true, xlm(1)));

  // ---------- what was open before ends where it began ----------
  const x = await over("clash", X, 420_000);
  check(statusOf((await oldClash.get(X)).status) === x.status, "it ended on the old contract");
  note(`#${X}, open before and settled after, on the old contract. Winner: ${who(x.winner)}`);
  const round = await until("the old round", 420_000, async () => {
    const r = await oldRooms.round(1, B);
    return ["Settled", "Refunded"].includes(statusOf(r.status)) && r;
  });
  const left = [await new Agon().rooms.leftBehind(ada.address), await new Agon().rooms.leftBehind(bo.address)];
  check(left[0] + left[1] >= xlm(19), `the old Rooms still owe Ada and Bo their XLM: ${left}`);
  note(`The round of ${clock(B)} is ${statusOf(round.status).toLowerCase()} on the old contract. In the old Rooms: Ada ${stroopsToXlm(left[0])}, Bo ${stroopsToXlm(left[1])} XLM`);
  for (const [i, p] of [ada, bo].entries()) {
    if (!left[i]) continue;
    const had = await xlmBalance(p.address);
    await p.send(`${p.name} takes ${stroopsToXlm(left[i])} XLM back out of the old Rooms`, await new Agon().rooms.takeBack(p.address, left[i]));
    check((await xlmBalance(p.address)) - had === left[i], `${p.name} has exactly that much more`);
    check((await new Agon().rooms.leftBehind(p.address)) === 0n, `nothing of ${p.name} is left there`);
  }

  // ---------- nobody gets in late, relay or not ----------
  const refused = await late(NEW);
  check(refused.status === "FAILED" && refused.said === "BellTooClose", `the contract refuses it: ${refused.status} ${refused.said}`);
  note(`An open ${refused.left} s before the bell of ${clock(refused.bell)}, sent past the relay: refused on chain, BellTooClose`, refused.hash, true);

  const r = await over("royale", R, 1_200_000);
  note(`Royale #${R}, open before, ended after on the old contract. Winner: ${who(r.winner)}`);
  for (const id of [F, Z, Y]) {
    const f = await over("clash", id, 2_400_000);
    note(`#${id} is ${f.status.toLowerCase()} on the ${id >= 1000n ? "new" : "old"} contract. Winner: ${f.winner === vault ? `squad #${sq}` : who(f.winner)}`);
  }
  const season = await fresh.season.season();
  check(seasonFor(season) === NEW.season, "the new Season contract scores this week");
  const recorded = await until("the season to have them all", 420_000, async () => {
    const [c, y] = [await fresh.season.recorded(false, [X, Z, Y, F]), await fresh.season.recorded(true, [R])];
    return [...c, ...y].every(Boolean);
  });
  check(recorded, "one season has fights of both");
  const board = await fresh.season.board(season);
  note(`Season ${season} on the new contract has the four fights and the royale of both sets: ${board.map((s) => `${names().get(s.player) ?? (s.player === vault ? `squad #${sq}` : "an earlier run's account")} ${s.points} points`).join(", ")}`);

  // ---------- and back ----------
  const mine = await newRooms.balance(ada.address);
  const G = nextBoundary(JOIN_LEAD + 150);
  await ada.send(`Ada opens a fight on the new contract, bell ${clock(G)}`, await fresh.clash.open({ creator: ada.address, a: side("BTC", true), b: side("BTC", false), stake: xlm(1), startTs: G, rounds: 1, invited: bo.address }));
  const g = await newest(newClash, ada.address);
  await bo.send(`Bo joins #${g}`, await fresh.clash.join(g, bo.address, side("BTC", false)));
  await switchTo("old");
  const again = new Agon();
  check(currentSet().clash === OLD.clash && contractFor("clash", g) === NEW.clash, "going back, numbers still find their contract");
  const H = nextBoundary(JOIN_LEAD + 60);
  await ada.send(`Back on the old contracts, Ada opens a fight, bell ${clock(H)}`, await again.clash.open({ creator: ada.address, a: side("ETH", true), b: side("ETH", false), stake: xlm(1), startTs: H, rounds: 1, invited: bo.address }));
  const h = await newest(oldClash, ada.address);
  check(h < 1000n && h > Y, `it goes on counting there: ${h}`);
  check((await again.rooms.leftBehind(ada.address)) === mine, "what Ada has in the new Rooms is what was left behind now");
  if (mine) await ada.send(`Ada takes ${stroopsToXlm(mine)} XLM out of the new Rooms`, await again.rooms.takeBack(ada.address, mine));
  const back = await over("clash", g, 900_000);
  note(`#${g}, open when it went back, is ${back.status.toLowerCase()} on the new contract. Winner: ${who(back.winner)}`);
  // Nobody joined this one, so the keeper gives the stake back at its bell.
  check((await over("clash", h, 300_000)).status === "Cancelled", `Ada's stake in #${h} went back`);
  note("Done: everything that was open ended where it began, in both directions.");
}

try {
  await main();
} catch (e) {
  note(`Stopped: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await stop();
}
