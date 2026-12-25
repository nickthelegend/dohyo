/**
 * A drill of the quick bout on testnet: a contract of its own from a throwaway account, throwaway players, 0.1 XLM a
 * bout. The game, its contracts and deployments/testnet.json aren't touched, and nobody extends this contract's
 * storage, so it runs out by itself. Everything it says is read back from testnet; the winners are worked out again
 * here from drand's own answer and Reflector's prices.
 *
 *   pnpm drill:quick path/to/dohyo_quick.wasm [out.json]
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Contract, Keypair, TransactionBuilder, contract, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { INCLUSION_FEE, Oracle, TESTNET, bytesToHex, fetchRound, fund, payWith, sendOnce, server, uncompressG1, withMargin, xlmBalance } from "../packages/sdk/src/index.ts";
import { ownKeypair } from "./accounts.ts";
import { addr, deployOne } from "./deploy-set.ts";

const [wasm, out] = process.argv.slice(2);
if (!wasm) throw new Error("Give the built contract: pnpm drill:quick path/to/dohyo_quick.wasm");
const COINS = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "DOT", "LINK", "ATOM", "UNI"];
const STAKE = 1_000_000n;
const OK = rpc.Api.GetTransactionStatus.SUCCESS;
const spec = contract.Spec.fromWasm(readFileSync(wasm));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now() / 1000;
const report: Record<string, unknown> = { startedAt: new Date().toISOString(), wasmHash: createHash("sha256").update(readFileSync(wasm)).digest("hex") };
const save = () => out && writeFileSync(out, JSON.stringify(report, (_, v) => (typeof v === "bigint" ? String(v) : v), 1));
let checks = 0;
const check = (what: string, ok: boolean, got?: unknown) => {
  if (!ok) { save(); throw new Error(`NOT TRUE: ${what}${got === undefined ? "" : ` (${got})`}`); }
  checks++;
  console.log(`  ok  ${what}`);
};

mkdirSync(new URL("../.agon/", import.meta.url), { recursive: true });
const [deployer, ...players] = Array.from({ length: 13 }, () => ownKeypair("scripts/quick-drill.ts"));
for (const k of [deployer!, ...players]) await fund(server, TESTNET.friendbot, k.publicKey());
const made = await deployOne(deployer!, "quick", wasm, [addr(TESTNET.xlm), addr(TESTNET.feeds.crypto), addr(TESTNET.beacon), xdr.ScVal.scvVec(COINS.map((c) => xdr.ScVal.scvSymbol(c)))]);
const id = made.contract;
Object.assign(report, { contract: id, deployTx: made.deployTx });
console.log(`Drill contract ${id}`);

interface Bout {
  a: string; a_coin: string; b: string; b_coin: string; n: number; stake: bigint; status: [string]; joined_at: bigint; day_end: bigint; draw_round: bigint; number: Uint8Array;
  start_ts: bigint; rise: boolean; a_start: bigint; a_end: bigint; b_start: bigint; b_end: bigint; a_score: bigint; b_score: bigint; winner?: string; over_at: bigint; owed: string[];
}
const op = (fn: string, args: Record<string, unknown>) => new Contract(id).call(fn, ...spec.funcArgsToScVals(fn, args));
interface Ready { tx: ReturnType<typeof payWith>; fee: bigint }
/** Simulated and signed, but not sent. */
async function prepare(who: Keypair, fn: string, args: Record<string, unknown>): Promise<Ready> {
  const tx = new TransactionBuilder(await server.getAccount(who.publicKey()), { fee: String(INCLUSION_FEE), networkPassphrase: TESTNET.passphrase }).addOperation(op(fn, args)).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${fn}: ${(sim as rpc.Api.SimulateTransactionErrorResponse).error}`);
  const fee = BigInt(sim.minResourceFee);
  return { tx: payWith(who, tx, sim, Number(withMargin(fee))), fee };
}
async function send(r: Ready) {
  const { hash, got } = await sendOnce(server, r.tx);
  return { hash, ok: got.status === OK, ledger: got.ledger, at: got.createdAt, value: got.status === OK && got.returnValue ? (scValToNative(got.returnValue) as unknown) : undefined, charged: got.resultXdr.feeCharged };
}
const call = async (who: Keypair, fn: string, args: Record<string, unknown>) => {
  const r = await send(await prepare(who, fn, args));
  if (!r.ok) throw new Error(`${fn} failed on the ledger: ${r.hash}`);
  return r;
};
const refused = async (who: Keypair, fn: string, args: Record<string, unknown>) => prepare(who, fn, args).then(() => "went through", (e: Error) => e.message.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? e.message.slice(0, 200));
const read = async (fn: string, args: Record<string, unknown>) => {
  const sim = await server.simulateTransaction(new TransactionBuilder(await server.getAccount(deployer!.publicKey()), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op(fn, args)).setTimeout(60).build());
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${fn}: ${(sim as rpc.Api.SimulateTransactionErrorResponse).error}`);
  return scValToNative(sim.result!.retval) as unknown;
};
const get = (a: Keypair, n: number) => read("get", { opener: a.publicKey(), n }) as Promise<Bout>;
async function signature(round: bigint) {
  for (;;) {
    const r = await fetchRound(Number(round)).catch(() => null);
    if (r) return { bytes: Buffer.from(uncompressG1(r.signature)), randomness: Buffer.from(r.randomness, "hex") };
    await sleep(300);
  }
}
const oracle = new Oracle();
/** Works the whole bout out again without the contract. */
async function proof(b: Bout, randomness: Buffer) {
  const name = Buffer.concat([Buffer.from("dohyo-quick"), addr(id).toXDR(), addr(b.a).toXDR(), nativeToScVal(b.n, { type: "u32" }).toXDR().subarray(4), randomness]);
  const number = createHash("sha256").update(name).digest();
  const piece = number.readBigUInt64BE(0) % 240n;
  const end = b.day_end - piece * 300n;
  const price = async (coin: string, ts: bigint) => (await oracle.at({ feed: 0, symbol: coin }, ts))?.price;
  const p = await Promise.all([price(b.a_coin, end - 300n), price(b.a_coin, end), price(b.b_coin, end - 300n), price(b.b_coin, end)]);
  if (p.some((x) => x === undefined)) throw new Error("Reflector has no price for the drawn minutes any more");
  const way = number[31]! & 1 ? 1n : -1n;
  const went = (from: bigint, to: bigint) => (((to - from) * 1_000_000_000n) / from) * way;
  const [x, y] = [went(p[0]!, p[1]!), went(p[2]!, p[3]!)];
  return { number: number.toString("hex"), start: end - 300n, rise: way === 1n, x, y, winner: x === y ? undefined : x > y ? b.a : b.b };
}
const agrees = async (b: Bout, randomness: Buffer) => {
  const w = await proof(b, randomness);
  return w.number === bytesToHex(b.number) && w.start === b.start_ts && w.rise === b.rise && w.x === b.a_score && w.y === b.b_score && w.winner === (b.winner ?? undefined);
};

console.log("\n1. From the press to the payment, one player and one who answers at once");
const times: Record<string, number | string>[] = [];
for (let i = 0; i < 4; i++) {
  const [a, b] = [players[0]!, players[1]!];
  const before = (await xlmBalance(a.publicKey())) + (await xlmBalance(b.publicKey()));
  const t0 = now();
  const o = await call(a, "open", { player: a.publicKey(), coin: COINS[i]!, stake: STAKE });
  const t1 = now();
  const j = await call(b, "join", { opener: a.publicKey(), n: o.value, player: b.publicKey(), coin: COINS[i + 1]! });
  const t2 = now();
  const m = await get(a, Number(o.value));
  const s = await signature(m.draw_round);
  const t3 = now();
  const f = await call(deployer!, "finish", { opener: a.publicKey(), n: o.value, signature: s.bytes });
  const t4 = now();
  const done = await get(a, Number(o.value));
  check(`bout ${o.value}: ${done.a_coin} against ${done.b_coin}, ${new Date(Number(done.start_ts) * 1000).toISOString().slice(0, 16)}, the bigger ${done.rise ? "rise" : "fall"} wins, ${done.status[0]}; the same worked out here`, await agrees(done, s.randomness));
  const after = (await xlmBalance(a.publicKey())) + (await xlmBalance(b.publicKey()));
  check("what the two lost together is their network fees, no stroop more", before - after === o.charged + j.charged, `${before - after} and ${o.charged + j.charged}`);
  times.push({ open: +(t1 - t0).toFixed(1), join: +(t2 - t1).toFixed(1), number: +(t3 - t2).toFixed(1), pay: +(t4 - t3).toFixed(1), all: +(t4 - t0).toFixed(1), fees: `${o.charged}/${j.charged}/${f.charged}`, openTx: o.hash, joinTx: j.hash, finishTx: f.hash });
  console.log(`      open ${times[i]!.open} s, join ${times[i]!.join} s, number ${times[i]!.number} s, payment ${times[i]!.pay} s: ${times[i]!.all} s`);
}
report.times = times;

console.log("\n2. Five openers and five joiners prepared at the same moment");
const fives = players.slice(2, 12);
const [openers, joiners] = [fives.slice(0, 5), fives.slice(5)];
const opens = await Promise.all(openers.map((k, i) => prepare(k, "open", { player: k.publicKey(), coin: COINS[i]!, stake: STAKE })));
const opened = await Promise.all(opens.map(send));
report.fiveOpened = opened.map((o) => ({ tx: o.hash, ledger: o.ledger, ok: o.ok }));
check(`all five opened, in ${new Set(opened.map((o) => o.ledger)).size} ledger(s): ${opened.map((o) => o.ledger).join(" ")}`, opened.every((o) => o.ok && o.value === 1));
const joins = await Promise.all(joiners.map((k, i) => prepare(k, "join", { opener: openers[i]!.publicKey(), n: 1, player: k.publicKey(), coin: COINS[i + 5]! })));
const joined = await Promise.all(joins.map(send));
report.fiveJoined = joined.map((o) => ({ tx: o.hash, ledger: o.ledger, ok: o.ok }));
check(`all five joined, in ${new Set(joined.map((o) => o.ledger)).size} ledger(s): ${joined.map((o) => o.ledger).join(" ")}`, joined.every((o) => o.ok));
const five = await Promise.all(openers.map((k) => get(k, 1)));
const rounds = new Map<bigint, Awaited<ReturnType<typeof signature>>>();
for (const b of five) if (!rounds.has(b.draw_round)) rounds.set(b.draw_round, await signature(b.draw_round));
const finished = await Promise.all((await Promise.all(joiners.map((k, i) => prepare(k, "finish", { opener: openers[i]!.publicKey(), n: 1, signature: rounds.get(five[i]!.draw_round)!.bytes })))).map(send));
report.fiveFinished = finished.map((o) => ({ tx: o.hash, ledger: o.ledger, ok: o.ok }));
check(`all five finished, in ${new Set(finished.map((o) => o.ledger)).size} ledger(s)`, finished.every((o) => o.ok));
const ended = await Promise.all(openers.map((k) => get(k, 1)));
for (const b of ended) check(`${b.a_coin} against ${b.b_coin}: round ${b.draw_round}, ${b.status[0]}, the same worked out here`, await agrees(b, rounds.get(b.draw_round)!.randomness));
check(`five numbers from ${rounds.size} round(s), all different`, new Set(ended.map((b) => bytesToHex(b.number))).size === 5);

console.log("\n3. What has to be refused, and taking back");
const [p, q] = [players[2]!, players[3]!];
const own = { opener: p.publicKey(), n: 2 };
await call(p, "open", { player: p.publicKey(), coin: "BTC", stake: STAKE });
for (const [what, code, who, fn, args] of [
  ["a second open bout", "4", p, "open", { player: p.publicKey(), coin: "ETH", stake: STAKE }],
  ["less than 0.1 XLM", "2", q, "open", { player: q.publicKey(), coin: "BTC", stake: STAKE - 1n }],
  ["a coin that isn't on the list", "3", q, "open", { player: q.publicKey(), coin: "USDC", stake: STAKE }],
  ["joining one's own bout", "6", p, "join", { ...own, player: p.publicKey(), coin: "ETH" }],
  ["the same coin", "7", q, "join", { ...own, player: q.publicKey(), coin: "BTC" }],
  ["finishing before anybody joined", "8", q, "finish", { ...own, signature: undefined }],
  ["taking back when nothing of one's own is open", "5", q, "take_back", { player: q.publicKey() }],
] as [string, string, Keypair, string, Record<string, unknown>][]) {
  const got = await refused(who, fn, args);
  check(`${what} is refused with #${code}`, got === code, got);
}
const back = await call(p, "take_back", { player: p.publicKey() });
report.takenBack = back.hash;
check("the owner takes the open bout back", (await get(p, 2)).status[0] === "TakenBack");
await call(p, "open", { player: p.publicKey(), coin: "SOL", stake: STAKE });
await call(q, "join", { ...own, n: 3, player: q.publicKey(), coin: "ADA" });
const last = await get(p, 3);
const early = await refused(q, "finish", { ...own, n: 3, signature: undefined });
check("finishing without the number is refused with #10", early === "10", early);
const s = await signature(last.draw_round);
const wrong = await refused(q, "finish", { ...own, n: 3, signature: [...rounds.values()][0]!.bytes });
check("another round's signature is refused with #10", wrong === "10", wrong);
// Somebody brings the round to the beacon. From then on the bout ends without a signature.
await (async () => {
  const tx = new TransactionBuilder(await server.getAccount(q.publicKey()), { fee: String(INCLUSION_FEE), networkPassphrase: TESTNET.passphrase }).addOperation(new Contract(TESTNET.beacon).call("submit", nativeToScVal(last.draw_round, { type: "u64" }), xdr.ScVal.scvBytes(s.bytes))).setTimeout(120).build();
  const sim = (await server.simulateTransaction(tx)) as rpc.Api.SimulateTransactionSuccessResponse;
  check("the round is brought to the beacon", (await send({ tx: payWith(q, tx, sim, Number(withMargin(BigInt(sim.minResourceFee)))), fee: 0n })).ok);
})();
await call(q, "finish", { ...own, n: 3, signature: undefined });
const end = await get(p, 3);
check(`then it ends without a signature: ${end.status[0]}, the same worked out here`, await agrees(end, s.randomness));
check("and a second time it is refused with #9", (await refused(q, "finish", { ...own, n: 3, signature: undefined })) === "9");
check("the contract holds nothing any more", (await xlmBalance(id)) === 0n, await xlmBalance(id));
report.finishedAt = new Date().toISOString();
report.checks = checks;
save();
console.log(`\n${checks} checks on ${id}`);
