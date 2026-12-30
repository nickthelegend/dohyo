/**
 * One player tries each mode on testnet. The squad uses a passkey, a second key and one bot.
 * It makes its own throwaway account from friendbot, so it needs no keys.
 *
 *   pnpm start            (in another terminal)
 *   pnpm solo             DOHYO_SERVER=http://localhost:5190 by default
 *
 * Prints and saves every transaction hash, and how long the house took to answer.
 */
import "../packages/sdk/src/old-names.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  Agon, JOIN_LEAD, SocialClient, TESTNET, memorySessions, returnOf, fund, market, nextBoundary, sendWithKeypair, statusOf, stroopsToXlm, vaultCall,
  type Clash, type Handle, type Tx,
} from "../packages/sdk/dist/index.js";
import { ownKeypair } from "./accounts.ts";
import { server as rpc } from "./lib.ts";
import { ScriptPasskey } from "../apps/server/test/testnet/script-account.ts";
import { makeSquad, signVote, type Vote } from "./squad.ts";

const SERVER = process.env.DOHYO_SERVER ?? "http://localhost:5190";
const XLM = 10_000_000n;
const now = () => Math.floor(Date.now() / 1000);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const side = (symbol: string, up: boolean) => ({ market: { feed: market(symbol).feed as number, symbol }, up });

const me = ownKeypair("pnpm solo");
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

log("Funded the player", (await fund(rpc, TESTNET.friendbot, who)).hash);
await server("/house/meet", { address: who }); // this script signs for itself, so the relay never sees it
console.log(`playing as ${who}\n`);

// --- a clash with an open corner ---
const start = nextBoundary(JOIN_LEAD + 75);
const id = await send<bigint>("Opened a clash: XLM up, any rival", agon.clash.h, agon.clash.open({ creator: who, a: side("XLM", true), stake: 2n * XLM, startTs: start, rounds: 1 }));
const taken = await until<Clash>("the house taking the clash", 60, async () => {
  const c = await agon.clash.get(id);
  return statusOf(c.status) === "Matched" && c;
});
log(`${nameOf(taken.value.joiner)} took clash #${id} with ${taken.value.b.market.symbol} ${taken.value.b.up ? "up" : "down"}`, undefined, taken.seconds);

// --- a room round ---
await send("Put 10 XLM in the room wallet", agon.rooms.h, agon.rooms.deposit(who, 10n * XLM));
const lock = nextBoundary(JOIN_LEAD + 40);
await send(`Bet 1 XLM up in room 1 for the ${new Date(lock * 1000).toISOString().slice(11, 16)} round`, agon.rooms.h, agon.rooms.bet(who, 1, lock, true, XLM));
const bet = await until("a bet on the other side", 40, async () => {
  const r = await agon.rooms.round(1, lock);
  return r.down_pool > 0n && r;
});
log(`The other side has ${stroopsToXlm(bet.value.down_pool)} XLM down`, undefined, bet.seconds);

// --- a royale ---
const bell = nextBoundary(JOIN_LEAD + 45);
const pool = ["BTC", "ETH", "XLM", "SOL"].map((s) => ({ feed: 0, symbol: s }));
const rid = await send<bigint>("Opened a two-seat royale", agon.royale.h, agon.royale.create({ creator: who, stake: XLM, startTs: bell, maxPlayers: 2, pool, pick: 2 }));
const entered = await until("the house entering the royale", 40, async () => {
  const r = await agon.royale.get(rid);
  return r.entries.length === 2 && r;
});
log(`${nameOf(entered.value.entries[1].player)} entered royale #${rid}`, undefined, entered.seconds);

// --- a squad: one second key and one house seat, then a vault move signed by you and co-signed by the house ---
const passkey = new ScriptPasskey();
const { id: sid, vault, founder, bot } = await makeSquad(me, "Solo Owls", 5n, server, log, { url: SERVER, passkey });
const origin = "http://localhost:5190";
const client = new SocialClient({ server: `${SERVER}/api`, sessions: memorySessions(), origin });
await client.signIn(founder, passkey.signEntry(origin));
const vtx = await agon.clash.open({ creator: vault, a: side("ETH", true), stake: 2n * XLM, startTs: nextBoundary(JOIN_LEAD + 60), rounds: 1 });
const pr = await client.game<Vote>("POST", `/squads/${sid}/proposals`, vaultCall(vtx, vault));
const opened = await signVote(passkey.at(origin), sid, pr, client);
const squadFight = await returnOf<bigint>(opened);
const signed = await server<{ signers: string[] }>(`/squads/${sid}/proposals/${pr.id}`);
if (signed.signers.join() !== [founder, bot].join()) throw new Error("Expected a passkey and one bot signature.");
log(`Squad #${sid} opened clash #${squadFight} by passkey and bot`, opened);
const matched = await until("the squad finding a rival", 90, async () => {
  const fight = await agon.clash.get(squadFight);
  return fight.creator === vault && !!fight.joiner && statusOf(fight.status) === "Matched" && fight;
});
log(`Squad #${sid} faces ${nameOf(matched.value.joiner)}`);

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

const settled = await until("the squad verdict", Number(matched.value.start_ts) + 480 - now(), async () => {
  const fight = await agon.clash.get(squadFight);
  return ["Settled", "Refunded"].includes(statusOf(fight.status)) && !fight.stale && fight;
});
log(`Squad clash #${squadFight} ended: ${settled.value.winner === vault ? "won" : settled.value.winner ? "lost" : "draw"}`);

mkdirSync(new URL("./.live/", import.meta.url), { recursive: true });
const out = new URL(`./.live/solo-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`, import.meta.url);
writeFileSync(out, JSON.stringify({ player: who, clash: String(id), royale: String(rid), squad: String(sid), squadFight: String(squadFight), vault, steps }, null, 2));
console.log(`\nsaved ${out.pathname}`);
