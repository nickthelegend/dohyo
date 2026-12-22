/**
 * One account plays every mode alone against the house bots, on testnet, through the running server.
 * It makes its own throwaway account from friendbot, so it needs no keys.
 *
 *   pnpm start            (in another terminal)
 *   pnpm solo             AGON_SERVER=http://localhost:5190 by default
 *
 * Prints and saves every transaction hash, and how long the house took to answer.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, rpc, xdr } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import {
  Agon, TESTNET, credentialAddress, hostCall, inviteMessage, market, nextBoundary, ruleIdsFor, sendWithKeypair, statusOf, stroopsToXlm,
  type Clash, type Handle, type Tx,
} from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "./lib.ts";

const SERVER = process.env.AGON_SERVER ?? "http://localhost:5190";
const XLM = 10_000_000n;
const now = () => Math.floor(Date.now() / 1000);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const side = (symbol: string, up: boolean) => ({ market: { feed: market(symbol).feed as number, symbol }, up });

const me = Keypair.random();
const who = me.publicKey();
const agon = new Agon(who);
const steps: { label: string; hash?: string; seconds?: number }[] = [];
function log(label: string, hash?: string, seconds?: number) {
  steps.push({ label, hash, seconds });
  console.log(`${label}${seconds !== undefined ? ` (${seconds} s)` : ""}${hash ? `\n    ${hash}` : ""}`);
}
async function send<T>(label: string, h: Handle, build: Promise<Tx>): Promise<T> {
  const { hash, result } = await sendWithKeypair<T>(h, await build, me);
  log(label, hash);
  return result;
}
async function until<T>(what: string, limit: number, fn: () => Promise<T | null | undefined | false>): Promise<{ value: T; seconds: number }> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return { value: v, seconds: Math.round((Date.now() - t0) / 1000) };
    if (Date.now() - t0 > limit * 1000) throw new Error(`${what} didn't happen in ${limit} s`);
    await sleep(1);
  }
}
async function server<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(SERVER + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${path}: ${j.error}`);
  return j;
}

const house = await server<{ ready: boolean; bots: { name: string; address: string }[] }>("/house");
if (!house.ready) throw new Error("the house bots aren't ready yet");
const nameOf = (a?: string | null) => house.bots.find((b) => b.address === a)?.name ?? (a === who ? "you" : a?.slice(0, 6));

const fb = await fetch(`${TESTNET.friendbot}?addr=${who}`);
if (!fb.ok) throw new Error(`friendbot ${fb.status}`);
noteScriptAccount(who, "pnpm solo");
await server("/house/meet", { address: who }); // this script signs for itself, so the relay never sees it
console.log(`playing as ${who}\n`);

// --- a clash with an open corner ---
const start = nextBoundary(75);
const id = await send<bigint>("Opened a clash: XLM up, any rival", agon.clash.h, agon.clash.open({ creator: who, a: side("XLM", true), stake: 2n * XLM, startTs: start, rounds: 1 }));
const taken = await until<Clash>("the house taking the clash", 60, async () => {
  const c = await agon.clash.get(id);
  return statusOf(c.status) === "Matched" && c;
});
log(`${nameOf(taken.value.joiner)} took clash #${id} with ${taken.value.b.market.symbol} ${taken.value.b.up ? "up" : "down"}`, undefined, taken.seconds);

// --- a room round ---
await send("Put 10 XLM in the room wallet", agon.rooms.h, agon.rooms.deposit(who, 10n * XLM));
const lock = nextBoundary(40);
await send(`Bet 1 XLM up in room 1 for the ${new Date(lock * 1000).toISOString().slice(11, 16)} round`, agon.rooms.h, agon.rooms.bet(who, 1, lock, true, XLM));
const bet = await until("the house betting the other side", 40, async () => {
  const r = await agon.rooms.round(1, lock);
  return r.down_pool > 0n && r;
});
log(`The house bet ${stroopsToXlm(bet.value.down_pool)} XLM down`, undefined, bet.seconds);

// --- a royale ---
const bell = nextBoundary(45);
const pool = ["BTC", "ETH", "XLM", "SOL"].map((s) => ({ feed: 0, symbol: s }));
const rid = await send<bigint>("Opened a two-seat royale", agon.royale.h, agon.royale.create({ creator: who, stake: XLM, startTs: bell, maxPlayers: 2, pool, pick: 2 }));
const entered = await until("the house entering the royale", 40, async () => {
  const r = await agon.royale.get(rid);
  return r.entries.length === 2 && r;
});
log(`${nameOf(entered.value.entries[1].player)} entered royale #${rid}`, undefined, entered.seconds);

// --- a squad: two house seats, then a vault move signed by you and co-signed by the house ---
const invite = ed25519.utils.randomSecretKey();
const sid = await send<bigint>("Started a squad", agon.squads.h, agon.squads.create({ founder: who, name: "Solo Owls", memberName: "Solo", key: me.rawPublicKey(), invite: ed25519.getPublicKey(invite) }));
const passes = Object.fromEntries(house.bots.map((b) => [b.address, Buffer.from(ed25519.sign(inviteMessage(sid, b.address), invite)).toString("hex")]));
const { hashes } = await server<{ hashes: string[] }>(`/house/squad/${sid}`, { passes });
hashes.forEach((h, i) => log(i === 1 ? `The third seat filled and the contract deployed the vault of squad #${sid}` : `A house bot took a seat in squad #${sid}`, h));
const vault = (await agon.squads.get(sid)).vault!;
const { Address, Contract, TransactionBuilder, nativeToScVal } = await import("@stellar/stellar-sdk");
const rpcServer = new rpc.Server(TESTNET.rpcUrl);
let pay = new TransactionBuilder(await rpcServer.getAccount(who), { fee: "100000", networkPassphrase: TESTNET.passphrase })
  .addOperation(new Contract(TESTNET.xlm).call("transfer", new Address(who).toScVal(), new Address(vault).toScVal(), nativeToScVal(5n * XLM, { type: "i128" })))
  .setTimeout(60)
  .build();
pay = await rpcServer.prepareTransaction(pay);
pay.sign(me);
const paid = await rpcServer.sendTransaction(pay);
await rpcServer.pollTransaction(paid.hash, { attempts: 30 });
log("Put 5 XLM in the vault", paid.hash);

const vtx = await agon.clash.open({ creator: vault, a: side("ETH", true), stake: 2n * XLM, startTs: nextBoundary(60), rounds: 1 });
const call = hostCall(vtx.built!);
const auth = call.auth.find((a) => credentialAddress(xdr.SorobanAuthorizationEntry.fromXDR(a, "base64")) === vault)!;
const contextRuleIds = ruleIdsFor(xdr.SorobanAuthorizationEntry.fromXDR(auth, "base64"), 0);
const expiration = (await rpcServer.getLatestLedger()).sequence + 300;
const pr = await server<{ id: string }>(`/squads/${sid}/proposals`, { summary: "Squad opens a clash: ETH up, 2 XLM", func: call.func, auth, otherAuth: [], contextRuleIds, expiration, createdBy: who });
const signed = await signAuthEntryWithSigners(auth, [new Ed25519Signer(me as never, TESTNET.oz.ed25519Verifier)], {
  networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds, expiration,
});
const done = await server<{ status: string; hash?: string; error?: string }>(`/squads/${sid}/proposals/${pr.id}`, { auth: signed, signer: who });
if (done.status !== "submitted") throw new Error(`squad move: ${done.error}`);
log("The squad's vault opened a clash: your signature plus one house co-signature", done.hash);

// --- the season pot ---
const season = await agon.season.season();
await send("Added 25 XLM to this season's pot", agon.season.h, agon.season.sponsor(who, season, 25n * XLM));

// --- the bell, five minutes, the verdict ---
console.log(`\nwaiting for the bell at ${new Date(start * 1000).toISOString().slice(11, 19)} UTC and five minutes of fight`);
const over = await until<Clash>("the verdict", start - now() + 420, async () => {
  const c = await agon.clash.get(id);
  return ["Settled", "Refunded"].includes(statusOf(c.status)) && c;
});
const c = over.value;
log(`Verdict on clash #${id}: ${c.winner ? `${nameOf(c.winner)} won` : "draw"}`, undefined, now() - (start + 300));
const rec = await until("the season recording the fight", 90, async () => (await agon.season.recorded(false, [id]))[0]);
const s = await agon.season.score(season, who);
log(`On the season board with ${s.points} points`, undefined, rec.seconds);
const ry = await until("the royale finishing", bell + 420 - now(), async () => {
  const r = await agon.royale.get(rid);
  return statusOf(r.status) === "Finished" && r;
});
log(`Royale #${rid}: ${nameOf(ry.value.winner)} is the last one standing`);
const round = await until("the room round settling", 120, async () => {
  const r = await agon.rooms.round(1, lock);
  return statusOf(r.status) !== "Open" && r;
});
log(`Room round: ${statusOf(round.value.status)}, ${round.value.outcome > 0 ? "up" : round.value.outcome < 0 ? "down" : "flat"}`);

mkdirSync(new URL("./.live/", import.meta.url), { recursive: true });
const out = new URL(`./.live/solo-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`, import.meta.url);
writeFileSync(out, JSON.stringify({ player: who, clash: String(id), royale: String(rid), squad: String(sid), vault, steps }, null, 2));
console.log(`\nsaved ${out.pathname}`);
