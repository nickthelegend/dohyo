/**
 * Deploys a new set of the game contracts to testnet beside the ones in use, with the same rooms, and records every
 * transaction in deployments/testnet.json. Nothing uses the new ones until `pnpm switch:contracts` says so.
 *
 *   pnpm build:contracts && pnpm deploy:testnet two
 *
 * It goes on where it stopped if something fails on the way. The squads contract stays: it was never in the way of a fight.
 */
import { Agon, DEPLOYED, SEASON, TESTNET, allSets, currentSet } from "../packages/sdk/src/index.ts";
import { addresses, copyRooms, deploySet, type SetRecord } from "./deploy-set.ts";
import { deploymentSource } from "./write-deployment.ts";
import { identity, readDeployments, wasmFile, writeDeployments } from "./lib.ts";

/** Far above the last fight on the contracts before, so a number says at a glance where it is from. */
const FIRST = 1_000;
const name = process.argv[2];
if (!/^[a-z]+$/.test(name ?? "")) throw new Error("Which set? For example: pnpm deploy:testnet two");
if (DEPLOYED.sets[name]) throw new Error(`"${name}" is deployed already.`);

const d = readDeployments() as { sets: Record<string, SetRecord>; pending?: Record<string, Partial<SetRecord>> };
const old = currentSet();
const agon = new Agon();
const season = Math.floor(Date.now() / 1000 / SEASON);
const top = Math.max(...allSets().flatMap((s) => [s.firstClash, s.firstRoyale]));
const first = top < FIRST ? FIRST : top + FIRST;
if (Number(await agon.clash.count()) >= first) throw new Error(`There are fights from #${first} on already.`);

// The season before this one has to be paid by its own contract first.
const last = await agon.season.summary(BigInt(season - 1));
if (!last.closed_at && (last.pot || (await agon.season.board(BigInt(season - 1))).length)) throw new Error(`Season ${season - 1} isn't closed yet. Run pnpm close:season --close first.`);

const done = d.pending?.[name] ?? {};
if (done.firstSeason && done.firstSeason !== season) throw new Error(`This deployment was begun in season ${done.firstSeason}. Take "${name}" out of "pending" in deployments/testnet.json and begin again.`);
const deployer = identity("agon-deployer");
const record = await deploySet(
  { deployer, wasm: (n) => wasmFile(n), xlm: TESTNET.xlm, feeds: TESTNET.feeds, beacon: TESTNET.beacon, after: { set: old, firstClash: first, firstRoyale: first, firstSeason: season } },
  done,
  (s) => writeDeployments(Object.assign(d, { pending: { ...d.pending, [name]: s } })),
);
await copyRooms(deployer, old, addresses(record));
d.sets[name] = record;
delete d.pending;
deploymentSource(d as never); // throws before anything is written if a part is missing
writeDeployments(d);
console.log(`\n"${name}" is on testnet and nothing uses it yet. Next: pnpm write:deployment, pnpm extend:storage --send, then pnpm switch:contracts ${name}`);
