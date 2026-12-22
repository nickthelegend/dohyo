/**
 * Deploys one set of the four game contracts, on testnet (deploy-testnet.ts) or on a local network (local-network/).
 * Every step is handed to `saved`, so a deployment that stops halfway goes on where it was.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Address, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { RoomsApi, SEASON, sendWithKeypair, server, type GameSet, type Room } from "../packages/sdk/src/index.ts";
import { submit } from "./lib.ts";

export const GAMES = ["clash", "rooms", "royale", "season"] as const;
export type GameName = (typeof GAMES)[number];
export interface Deployment {
  contract: string;
  wasmHash: string;
  uploadTx: string;
  deployTx: string;
  deployLedger: number;
  deployedAt: string;
}
export type SetRecord = Record<GameName, Deployment> & { firstClash: number; firstRoyale: number; firstSeason?: number };

export const addr = (a: string) => new Address(a).toScVal();
const u64 = (n: number | bigint) => nativeToScVal(BigInt(n), { type: "u64" });
/** Contract struct values are maps with their field names sorted. */
export const struct = (o: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: o[k] })));

export interface Plan {
  deployer: Keypair;
  /** The built contract. */
  wasm(name: GameName): string;
  xlm: string;
  feeds: { crypto: string; fx: string };
  beacon: string;
  /** Where the new numbers begin, and the set before this one. Without it these are the first contracts, from before they took such numbers. */
  after?: { set: GameSet; firstClash: number; firstRoyale: number; firstSeason: number };
}

/** The transaction that put this code on testnet, if one of ours did and it is still there. */
async function uploaded(wasmHash: string): Promise<string | undefined> {
  const code = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, "hex") }));
  if (!(await server.getLedgerEntries(code)).entries[0]?.liveUntilLedgerSeq) return undefined;
  for (const file of ["testnet", "rehearsal"]) {
    const path = new URL(`../deployments/${file}.json`, import.meta.url);
    if (!existsSync(path)) continue;
    const d = JSON.parse(readFileSync(path, "utf8")) as Record<string, Record<string, Record<string, unknown>>>;
    for (const s of [...Object.values(d.sets ?? {}), ...Object.values(d.pending ?? {})]) for (const c of Object.values(s) as Partial<Deployment>[]) if (c?.wasmHash === wasmHash) return c.uploadTx;
  }
}

export async function deployOne(deployer: Keypair, name: string, file: string, args: xdr.ScVal[]): Promise<Deployment> {
  const wasm = readFileSync(file);
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  const uploadTx = (await uploaded(wasmHash)) ?? (await submit(deployer, Operation.uploadContractWasm({ wasm }), `${name}: upload`)).hash;
  const dep = await submit(
    deployer,
    Operation.createCustomContract({ address: new Address(deployer.publicKey()), wasmHash: Buffer.from(wasmHash, "hex"), salt: randomBytes(32), constructorArgs: args }),
    `${name}: deploy`,
  );
  return { contract: Address.fromScVal(dep.returnValue!).toString(), wasmHash, uploadTx, deployTx: dep.hash, deployLedger: dep.ledger, deployedAt: new Date().toISOString() };
}

export async function deploySet(p: Plan, done: Partial<SetRecord>, saved: (s: Partial<SetRecord>) => void): Promise<SetRecord> {
  const feeds = xdr.ScVal.scvVec([addr(p.feeds.crypto), addr(p.feeds.fx)]);
  const a = p.after;
  // Built when its turn comes, so Season sees the Clash and Royale just deployed.
  const args: Record<GameName, () => xdr.ScVal[]> = {
    clash: () => [addr(p.xlm), feeds, ...(a ? [u64(a.firstClash)] : [])],
    rooms: () => [addr(p.xlm), feeds],
    royale: () => [addr(p.xlm), feeds, addr(p.beacon), ...(a ? [u64(a.firstRoyale)] : [])],
    season: () => [
      addr(p.xlm), addr(done.clash!.contract), addr(done.royale!.contract), u64(SEASON),
      ...(a ? [struct({ clash: addr(a.set.clash), royale: addr(a.set.royale), first_clash: u64(a.firstClash), first_royale: u64(a.firstRoyale), first_season: u64(a.firstSeason) })] : []),
    ],
  };
  done.firstClash = a?.firstClash ?? 1;
  done.firstRoyale = a?.firstRoyale ?? 1;
  if (a) done.firstSeason = a.firstSeason;
  for (const name of GAMES) {
    if (!done[name]) saved(Object.assign(done, { [name]: await deployOne(p.deployer, name, p.wasm(name), args[name]()) }));
    console.log(`  ${name}: ${done[name]!.contract}`);
  }
  return done as SetRecord;
}
/** The contracts' addresses, as the SDK takes them. */
export const addresses = (s: SetRecord): GameSet => ({ clash: s.clash.contract, rooms: s.rooms.contract, royale: s.royale.contract, season: s.season.contract, firstClash: s.firstClash, firstRoyale: s.firstRoyale });

const roomsOf = async (set: GameSet, who: string) => (await new RoomsApi(who, set).rooms()).sort((x, y) => x.id - y.id);
const same = (x: Room, y?: Room) => !!y && x.id === y.id && x.name === y.name && x.period === y.period && x.market.symbol === y.market.symbol && x.market.feed === y.market.feed;

/** Opens the same rooms in the same order, so room 3 stays room 3. Goes on where an earlier try stopped. */
export async function copyRooms(deployer: Keypair, from: GameSet, to: GameSet): Promise<string[]> {
  const who = deployer.publicKey();
  const [old, now] = [await roomsOf(from, who), await roomsOf(to, who)];
  now.forEach((r, i) => {
    if (!same(old[i], r)) throw new Error(`room ${r.id} is ${r.name} on the new contract and ${old[i]?.name ?? "missing"} on the old one`);
  });
  const api = new RoomsApi(who, to);
  const hashes: string[] = [];
  for (const r of old.slice(now.length)) {
    const sent = await sendWithKeypair(api.h, await api.createRoom(who, r.name, r.market, Number(r.period)), deployer);
    hashes.push(sent.hash);
    console.log(`  room ${r.id}, ${r.name}: ${sent.hash}`);
  }
  const made = await roomsOf(to, who);
  if (made.length !== old.length || !old.every((r, i) => same(r, made[i]))) throw new Error("the rooms on the new contract aren't the old ones");
  return hashes;
}
