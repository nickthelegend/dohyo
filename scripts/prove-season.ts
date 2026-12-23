/**
 * Proves a season payout on testnet without waiting a week: deploys a second copy of the live Season contract
 * (same wasm hash, same Clash and Royale contracts) whose seasons last 30 minutes instead of 7 days, has three
 * throwaway accounts fight real clashes, sponsors the pot, records the fights, waits out the two-hour grace,
 * and closes the season. Every account comes from friendbot, so it needs no keys.
 *
 *   npx tsx scripts/prove-season.ts           play, then wait and close (about two and a half hours)
 *   npx tsx scripts/prove-season.ts --close   only the last step, from deployments/season-proof.json
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { Address, Keypair, Operation, nativeToScVal } from "@stellar/stellar-sdk";
import {
  Agon, Handle, JOIN_LEAD, TESTNET, market, nextBoundary, resultOf, sendWithKeypair, statusOf, stroopsToXlm,
  type SeasonStanding, type Side, type Tx,
} from "../packages/sdk/dist/index.js";
import { noteScriptAccount, readDeployments, submit } from "./lib.ts";

const FILE = fileURLToPath(new URL("../deployments/season-proof.json", import.meta.url));
const LENGTH = 1800;
const GRACE = 7200;
const XLM = 10_000_000n;
const now = () => Math.floor(Date.now() / 1000);
const at = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 19);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

interface Proof {
  note: string;
  contract: string;
  wasmHash: string;
  lengthSeconds: number;
  season: number;
  endsAt: number;
  steps: { label: string; hash: string }[];
  board?: { player: string; points: number }[];
  paid?: { who: string; amount: string }[];
}

async function account(): Promise<Keypair> {
  const kp = Keypair.random();
  const r = await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
  noteScriptAccount(kp.publicKey(), "scripts/prove-season.ts");
  return kp;
}
const seasonOf = (p: Proof, kp: Keypair) => new Handle("season", p.contract, kp.publicKey());

async function play(): Promise<Proof> {
  const d = readDeployments() as { sets: Record<string, Record<string, { contract: string; wasmHash: string }>>; timeline: { set: string }[] };
  const live = d.sets[d.timeline.at(-1)!.set];
  const [a, b, c, sponsor] = [await account(), await account(), await account(), await account()];
  const args = [TESTNET.xlm, live.clash.contract, live.royale.contract].map((x) => new Address(x).toScVal());
  const dep = await submit(
    sponsor,
    Operation.createCustomContract({
      address: new Address(sponsor.publicKey()),
      wasmHash: Buffer.from(live.season.wasmHash, "hex"),
      salt: randomBytes(32),
      constructorArgs: [...args, nativeToScVal(BigInt(LENGTH), { type: "u64" })],
    }),
    "deploy the 30-minute Season",
  );
  // The fights take six minutes and a verdict; start them in a season with room for that.
  let season = Math.floor(now() / LENGTH);
  if ((season + 1) * LENGTH - now() < 13 * 60) season += 1;
  const p: Proof = {
    note: "A second copy of the live Season contract with 30-minute seasons, to show a payout without waiting a week. Same wasm, same Clash and Royale contracts, throwaway testnet accounts.",
    contract: Address.fromScVal(dep.returnValue!).toString(),
    wasmHash: live.season.wasmHash,
    lengthSeconds: LENGTH,
    season,
    endsAt: (season + 1) * LENGTH,
    steps: [{ label: "Deployed the 30-minute Season", hash: dep.hash }],
  };
  const save = () => writeFileSync(FILE, JSON.stringify(p, null, 2) + "\n");
  const send = async <T>(label: string, h: Handle, build: Promise<Tx>, kp: Keypair): Promise<T> => {
    const tx = await build;
    const r = resultOf<T>(tx);
    const { hash } = await sendWithKeypair(h, tx, kp);
    p.steps.push({ label, hash });
    save();
    console.log(`${label}\n    ${hash}`);
    return r;
  };
  save();
  const sh = seasonOf(p, sponsor);
  await send(`Sponsored season ${season} with 100 XLM`, sh, sh.build("sponsor", { from: sponsor.publicKey(), season: BigInt(season), amount: 100n * XLM }), sponsor);

  const start = Math.max(nextBoundary(JOIN_LEAD + 90), season * LENGTH);
  if (start - now() > JOIN_LEAD + 280) {
    console.log(`waiting for ${at(start - JOIN_LEAD - 240)}`);
    await sleep(Math.max(0, start - now() - JOIN_LEAD - 240));
  }
  const side = (symbol: string, up: boolean): Side => ({ market: { feed: market(symbol).feed as number, symbol }, up }) as Side;
  const ids: bigint[] = [];
  for (const [x, y, symbol] of [[a, b, "BTC"], [b, c, "ETH"], [c, a, "XLM"]] as const) {
    const ax = new Agon(x.publicKey());
    const ay = new Agon(y.publicKey());
    const id = await send<bigint>(`Opened a clash on ${symbol}`, ax.clash.h, ax.clash.open({ creator: x.publicKey(), a: side(symbol, true), b: side(symbol, false), stake: 2n * XLM, startTs: start, rounds: 1, invited: y.publicKey() }), x);
    await send(`Rival joined clash #${id}`, ay.clash.h, ay.clash.join(id, y.publicKey(), side(symbol, false)), y);
    ids.push(id);
  }
  console.log(`fighting ${at(start)} to ${at(start + 300)}`);
  await sleep(start + 335 - now());
  const reader = new Agon(a.publicKey());
  for (const id of ids) {
    for (let i = 0; ; i++) {
      const s = statusOf((await reader.clash.get(id)).status);
      if (s === "Settled" || s === "Refunded") break;
      if (i > 60) throw new Error(`clash #${id} is still ${s}`);
      // A running Dohyo keeper usually settles first; if none does, this account settles it.
      if (i >= 6) {
        try {
          await send(`Settled clash #${id}`, reader.clash.h, reader.clash.settle(id), a);
        } catch (e) {
          console.log(`settle #${id}: ${(e as Error).message}`);
        }
      }
      await sleep(5);
    }
    await send(`Recorded clash #${id} for the season`, sh, sh.build("record_clash", { id }), sponsor);
  }
  p.board = (await sh.read<SeasonStanding[]>("board", { season: BigInt(season) })).map((s) => ({ player: s.player, points: s.points }));
  save();
  console.log("board", p.board);
  return p;
}

async function close(p: Proof) {
  const kp = await account();
  const h = seasonOf(p, kp);
  const open = p.endsAt + GRACE;
  if (now() < open) {
    const early = await h.build("close", { season: BigInt(p.season) }).then(() => "went through", (e: Error) => e.message);
    console.log(`closing early: ${early}`);
    if (early === "went through") throw new Error("the contract let a season close before its grace period ended");
    console.log(`waiting for ${at(open)} UTC`);
    while (now() < open + 15) await sleep(20);
  }
  const tx = await h.build("close", { season: BigInt(p.season) });
  const r = resultOf<{ paid: { who: string; amount: bigint }[]; rolled: bigint }>(tx);
  const { hash } = await sendWithKeypair(h, tx, kp);
  p.steps.push({ label: `Closed season ${p.season} and paid the top ${r.paid.length}`, hash });
  p.paid = r.paid.map((x) => ({ who: x.who, amount: `${stroopsToXlm(x.amount)} XLM` }));
  writeFileSync(FILE, JSON.stringify(p, null, 2) + "\n");
  console.log(`closed\n    ${hash}`, p.paid);
}

if (process.argv.includes("--close")) {
  if (!existsSync(FILE)) throw new Error("run it without --close first");
  await close(JSON.parse(readFileSync(FILE, "utf8")) as Proof);
} else await close(await play());
