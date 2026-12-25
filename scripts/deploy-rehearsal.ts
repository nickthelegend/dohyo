/**
 * Two sets of the game contracts on testnet for rehearsing a change of contracts: "old" runs the programs that are live
 * now, "new" the ones that follow. Same feeds, beacon and rooms as the live game, addresses of their own, and only
 * deployments/rehearsal.json knows them. The live contracts and deployments/testnet.json aren't touched.
 *
 *   pnpm build:contracts && pnpm rehearse:deploy        then e2e/rehearsal.ts
 *
 * A throwaway friendbot account pays. Its key stays in .agon/ (gitignored) and is never printed. Nobody extends these
 * contracts' storage, so they run out by themselves.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { SEASON, TESTNET, currentSet, fund, server } from "../packages/sdk/src/index.ts";
import { ownKeypair } from "./accounts.ts";
import { GAMES, addresses, copyRooms, deploySet, type GameName, type SetRecord } from "./deploy-set.ts";
import { readDeployments, wasmFile, writeDeployments } from "./lib.ts";
import { DEPLOYMENTS } from "./write-deployment.ts";

if (!DEPLOYMENTS.endsWith("/rehearsal.json")) throw new Error("Run it with pnpm rehearse:deploy, so that it can't touch the live game's file.");
const live = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8")) as { squads: unknown; sets: Record<string, SetRecord>; timeline: { set: string }[] };
const today = live.sets[live.timeline.at(-1)!.set];
if (addresses(today).clash !== currentSet().clash) throw new Error("The SDK isn't built for the live contracts. Run pnpm write:deployment first.");
const v1 = (n: GameName) => fileURLToPath(new URL(`../contracts/fixtures/${n}_v1.wasm`, import.meta.url));

const DIR = fileURLToPath(new URL("../.agon/", import.meta.url));
const KEY = `${DIR}rehearsal.secret`;
mkdirSync(DIR, { recursive: true });
if (!existsSync(KEY)) writeFileSync(KEY, ownKeypair("scripts/deploy-rehearsal.ts").secret(), { mode: 0o600 });
const deployer = Keypair.fromSecret(readFileSync(KEY, "utf8").trim());
if (!(await server.getAccountEntry(deployer.publicKey()).then(() => true, () => false))) await fund(server, TESTNET.friendbot, deployer.publicKey());

const d = (existsSync(DEPLOYMENTS) ? readDeployments() : {}) as { sets?: Record<string, SetRecord>; pending?: Record<string, Partial<SetRecord>> } & Record<string, unknown>;
Object.assign(d, {
  note: "A rehearsal of a change of contracts. Not the game: the app never reads this file unless it is built with DOHYO_DEPLOYMENT=rehearsal. These contracts are left to run out.",
  network: "testnet", deployer: deployer.publicKey(), squads: live.squads, timeline: d.timeline ?? [{ from: 0, set: "old" }], sets: d.sets ?? {},
});
const common = { deployer, xlm: TESTNET.xlm, feeds: TESTNET.feeds, beacon: TESTNET.beacon };
async function make(name: string, plan: Parameters<typeof deploySet>[0]) {
  console.log(`${name}:`);
  if (!d.sets![name]) {
    const made = await deploySet(plan, d.pending?.[name] ?? {}, (s) => writeDeployments(Object.assign(d, { pending: { ...d.pending, [name]: s } })));
    d.sets![name] = made;
    delete d.pending![name];
    writeDeployments(d);
  }
  await copyRooms(deployer, currentSet(), addresses(d.sets![name]));
}
await make("old", { ...common, wasm: v1 });
for (const g of GAMES) if (d.sets!.old[g].wasmHash !== today[g].wasmHash) throw new Error(`the ${g} program in contracts/fixtures isn't the one that is live`);
await make("new", { ...common, wasm: (n) => wasmFile(n), after: { set: addresses(d.sets!.old), firstClash: 1_000, firstRoyale: 1_000, firstSeason: Math.floor(Date.now() / 1000 / SEASON) } });
delete d.pending;
writeDeployments(d);
console.log(`\nBoth are on testnet. ${deployer.publicKey()} paid.`);
