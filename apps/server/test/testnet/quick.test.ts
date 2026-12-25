/**
 * This server's part in a quick bout, on testnet: a player opens one, a house bot answers, and the server finishes it.
 * Every account is new, and the log names them. The bots here are this test's own, not the ones on the public server.
 * How the contract draws and pays is checked by `pnpm drill:quick`.
 */
import { Account, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { Agon, TESTNET, fetchRound, fromWire, roundAt, sendWithKeypair, server, statusOf, uncompressG1, xlmBalance } from "@dohyo/sdk";
import { House } from "../../src/house.ts";
import { ensureFunded } from "../../src/keys.ts";
import { QuickBouts, onTestnet } from "../../src/quick.ts";
import { ours } from "./script-account.ts";

/** Half an XLM. */
const STAKE = 5_000_000n;
const until = async (what: string, is: () => boolean, seconds: number) => {
  for (let i = 0; i < seconds * 5; i++) {
    if (is()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${what} didn't happen within ${seconds} seconds`);
};

test("a player opens a quick bout, and it is answered and paid without another click", async () => {
  const [me, finisher, ...bots] = Array.from({ length: 5 }, () => Keypair.random());
  // The public page shows this bout too, so they are on the list of our own accounts before they do anything.
  for (const k of [me!, finisher!, ...bots]) ours(k.publicKey());
  await Promise.all([me!, finisher!, ...bots].map((k) => ensureFunded(k)));
  const house = new House({ TALOS: bots[0]!, MILON: bots[1]!, ATALANTA: bots[2]! });
  house.ready = true; // the other modes stay off
  const quick = new QuickBouts(onTestnet(finisher!), { answer: (b, joined) => house.quick(b, joined) });
  const stop = quick.start();
  const player = new Agon(me!.publicKey());
  try {
    await until("Reading testnet's week", () => quick.ready, 60);
    house.meet(me!.publicKey());
    console.log(`made for this test: ${[me!, finisher!, ...bots].map((k) => k.publicKey()).join(" ")}`);
    const t0 = Date.now();
    const { hash, result: n } = await sendWithKeypair<number>(player.quick.h, await player.quick.open(me!.publicKey(), "XLM", STAKE), me!);
    const mine = () => quick.list().over.find((b) => b.a === me!.publicKey() && b.n === n);
    const opened = Date.now();
    await until(`Bout ${n}`, () => !!mine(), 60);
    const all = Date.now() - t0;
    const b = fromWire(mine()!);
    console.log(`bout ${n}: XLM against ${b.b_coin}, ${b.rise ? "rise" : "fall"} on ${new Date(Number(b.start_ts) * 1000).toISOString()}: ${statusOf(b.status)}. Opened after ${(opened - t0) / 1000} s (${hash}), paid after ${all / 1000} s`);
    expect(house.has(b.b!)).toBe(true);
    // The server's answer is what the chain says.
    const chain = await player.quick.get(me!.publicKey(), n);
    expect({ ...chain, status: statusOf(chain.status), number: Buffer.from(chain.number).toString("hex") }).toEqual({ ...b, number: Buffer.from(b.number).toString("hex") });
    expect(statusOf(b.status) === "Won" ? b.winner : undefined).toBe(b.a_score === b.b_score ? undefined : b.a_score > b.b_score ? b.a : b.b);
    expect((await xlmBalance(me!.publicKey())) > 0n).toBe(true);
    console.log(quick.log.map((l) => `${l.what} ${l.hash}${l.seconds === undefined ? "" : `, ${l.seconds} s after the join`}`).join("\n"));
    console.log(house.log.map((l) => `${l.bot} ${l.action}, ${l.seconds} s after it opened`).join("\n"));
  } finally {
    stop();
  }
}, 300_000);

/** What the beacon knows about a round. */
async function onBeacon(round: number): Promise<string | undefined> {
  const call = new Contract(TESTNET.beacon).call("randomness", nativeToScVal(round, { type: "u64" }));
  const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(call).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(JSON.stringify(sim));
  const v = scValToNative(sim.result!.retval) as Uint8Array | null;
  return v ? Buffer.from(v).toString("hex") : undefined;
}

test("a server that doesn't finish anything, and whose account doesn't exist, still shows the bouts", async () => {
  const quick = new QuickBouts(onTestnet(Keypair.random()), { finishes: false });
  await quick.follow();
  const l = quick.list();
  expect(l.ready).toBe(true);
  expect(l.open.length + l.running.length + l.over.length).toBeGreaterThan(0);
}, 90_000);

test("the server can put a round on the beacon by itself, as it does when a price is late", async () => {
  const payer = Keypair.random();
  await ensureFunded(payer);
  const round = roundAt(Math.floor(Date.now() / 1000)) - 2;
  const real = await fetchRound(round);
  expect(await onBeacon(round)).toBeUndefined();
  const hash = await onTestnet(payer).bring(round, uncompressG1(real.signature));
  console.log(`round ${round} is on the beacon: ${hash}`);
  expect(await onBeacon(round)).toBe(real.randomness);
}, 90_000);
