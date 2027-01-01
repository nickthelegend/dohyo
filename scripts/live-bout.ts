/**
 * A real Live bout on testnet through a running server, step by step as the page does it, and then checked against Stellar:
 * the payout, and the winner worked out again from the signed prices that the contract kept.
 *
 *   pnpm live:bout                         against a bot
 *   pnpm live:bout --friend                between two accounts of ours, the second one joins like a friend with the link
 *   ... --coin SOL --against ETH --stake 2 --server http://localhost:8787
 *
 * It makes new accounts for every bout, keeps their keys outside this repository and puts them on the list of our own
 * (accounts.ts), so the page labels them as ours.
 */
import assert from "node:assert/strict";
import { Agon, TESTNET, liveFromWire, openGuest, raceAt, relay, scoresOf, signAuthWithKeypair, statusOf, tickFromWire, tickIsSigned, xlmBalance, type LiveWire, type TickWire } from "../packages/sdk/dist/index.js";
import { ownAccount, ownKeypair } from "./accounts.ts";

const arg = (name: string, other: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other);
const SERVER = arg("--server", "http://localhost:8787");
const friend = process.argv.includes("--friend");
const coin = arg("--coin", "XLM"), against = arg("--against", "ETH"), stake = BigInt(arg("--stake", "2")) * 10_000_000n;
const by = "scripts/live-bout.ts";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ask = async <T>(path: string, post = false): Promise<T> => {
  const r = await fetch(SERVER + path, post ? { method: "POST", body: "{}" } : undefined);
  const body = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${path}: ${body.error ?? r.status}`);
  return body;
};
interface List { contract: string | null; coins: string[]; error?: string; running: LiveWire[]; over: LiveWire[]; picks: Record<string, { bot: string; coin: string; move: string }>; log: { bout: string; what: string; hash?: string; seconds?: number }[] }
const tx = (hash?: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

const { live } = new Agon();
const who = await live.reporters();
const key = ownKeypair(by);
const began = Date.now();
const since = () => `${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s`;
const { a, n, opened, funded } = await openGuest(`${SERVER}/relay/guest`, key, coin, stake);
const pressed = Date.now();
console.log(`${since()}  ${a} opened bout ${n} with ${coin} for ${stake / 10_000_000n} XLM\n         ${tx(opened)}${funded ? `\n         (new account: ${tx(funded)})` : ""}`);
let second: { address: string; before: bigint } | undefined;
const mine = await xlmBalance(a);
if (friend) {
  await ask(`/house/hold/live/${a}:${n}`, true);
  const kp = await ownAccount(by);
  // Longer than a bot takes, so that it shows whether the bout really waits for the friend.
  await pause(12_000);
  assert.equal(statusOf((await live.get(a, n)).status), "Open", "A bot took a bout that is kept for a friend.");
  second = { address: kp.publicKey(), before: await xlmBalance(kp.publicKey()) };
  const sent = await relay(`${SERVER}/relay`, await signAuthWithKeypair(await live.join(a, n, kp.publicKey(), against), kp));
  console.log(`${since()}  ${kp.publicKey()} joined with ${against}\n         ${tx(sent.data.hash)}`);
}
let b = await live.get(a, n);
for (let i = 0; statusOf(b.status) === "Open"; i++) {
  if (i > 60) throw new Error("Nobody joined in a minute.");
  await pause(1_000);
  b = await live.get(a, n);
}
const pick = (await ask<List>("/live")).picks[`${a}:${n}`];
console.log(`${since()}  both picks are on Stellar: ${b.a_coin} against ${b.b_coin}${pick ? ` (${pick.bot}, a bot: ${pick.coin} had gone ${(Number(pick.move) / 1e7).toFixed(3)}% in the last minute)` : ""}. The race is from ${b.start_ts} to ${b.end_ts}, ${Number(b.start_ts - b.joined_at)} s after the join`);
if (!friend) assert(pick, "The bot didn't say what it went by.");
await pause(Number(b.start_ts) * 1000 - Date.now() + 1_500);
const ticks = async () => (await ask<{ ticks: TickWire[] }>(`/live/ticks?from=${b.start_ts}&to=${b.end_ts}`)).ticks.map(tickFromWire);
let seen = 0;
const moves = new Set<string>();
while (Date.now() < Number(b.end_ts) * 1000 + 300) {
  const t = await ticks();
  for (const x of t.slice(seen)) {
    assert(tickIsSigned(live.h.id, who, x), "a price that no reporter signed");
    const r = raceAt(t[0], x, b.a_coin, b.b_coin!);
    if (r) moves.add(`${r.a}:${r.b}`);
    if (r && x.at % 10 === 0) console.log(`${since()}  ${x.at - Number(b.start_ts)} s: ${b.a_coin} ${(Number(r.a) / 1e7).toFixed(4)}%, ${b.b_coin} ${(Number(r.b) / 1e7).toFixed(4)}%`);
  }
  seen = t.length;
  await pause(2_000);
}
console.log(`${since()}  ${seen} signed seconds, ${moves.size} of them with another standing`);
let done: LiveWire | undefined, log: List["log"][number] | undefined;
for (let i = 0; !done; i++) {
  if (i > 60) throw new Error("It isn't paid a minute after the end.");
  const list = await ask<List>("/live");
  done = list.over.find((x) => x.a === a && x.n === n);
  log = list.log.find((x) => x.bout === `${a}:${n}`);
  if (!done) await pause(500);
}
b = await live.get(a, n);
assert.deepEqual(liveFromWire(done), { ...b, status: statusOf(b.status) });
const again = scoresOf(b.seen)!;
assert.deepEqual([again.a, again.b], [b.a_score, b.b_score]);
assert.equal(b.winner, again.a === again.b ? undefined : again.a > again.b ? a : b.b);
const pct = (x: bigint) => `${(Number(x) / 1e7).toFixed(4)}%`;
console.log(`${since()}  ${statusOf(b.status)}: ${b.a_coin} ${pct(b.a_score)}, ${b.b_coin} ${pct(b.b_score)}. ${b.winner === a ? "The opener" : b.winner ? (friend ? "The friend" : "The bot") : "Nobody"} won. Paid ${log?.seconds} s after the end\n         ${tx(log?.hash)}`);
console.log(`         ${((Date.now() - pressed) / 1000).toFixed(0)} s from the opening to the payout`);
const got = (x: string) => (b.winner === x ? 2n * b.stake : b.winner ? 0n : b.stake);
assert.equal((await xlmBalance(a)) - mine, got(a));
// A friend's own account pays no fee either: the relay does.
if (second) assert.equal((await xlmBalance(second.address)) - second.before, got(second.address) - b.stake);
console.log(`         Checked on Stellar: the winner is the one that the signed prices say, and the payout is exactly both stakes.\n         https://stellar.expert/explorer/testnet/contract/${live.h.id} on ${TESTNET.passphrase}`);
