/**
 * Puts the quick bout's contract on testnet beside the others and records it in deployments/testnet.json.
 *
 *   pnpm deploy:quick <sha256 of the wasm that was read>          says what it would do, sends nothing
 *   pnpm deploy:quick <sha256> --send
 *
 * It has no owner and can't be changed afterwards, so it refuses any program but the one named, and reads the token, the
 * feed, the beacon and the coins back from testnet before it writes anything down.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { xdr } from "@stellar/stellar-sdk";
import { Oracle, QUICK_COINS, QuickApi, TESTNET } from "../packages/sdk/src/index.ts";
import { addr, deployOne } from "./deploy-set.ts";
import { identity, readDeployments, wasmFile, writeDeployments } from "./lib.ts";
import { deploymentSource } from "./write-deployment.ts";

const want = process.argv[2] ?? "";
if (!/^[0-9a-f]{64}$/.test(want)) throw new Error("Which program? pnpm deploy:quick <its sha256> [--send]");
const file = wasmFile("quick");
const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
if (hash !== want) throw new Error(`${file} is ${hash}, not the program that was named. Build it from the commit that was read.`);
const d = readDeployments() as { quick?: { contract: string } };
if (d.quick) throw new Error(`The quick bout is on testnet already: ${d.quick.contract}`);

// A coin Reflector doesn't quote could never win, and the list can't be changed later.
const oracle = new Oracle();
for (const symbol of QUICK_COINS) if (!(await oracle.last({ feed: 0, symbol }))) throw new Error(`Reflector has no price for ${symbol}.`);
const made = { token: TESTNET.xlm, feed: TESTNET.feeds.crypto, beacon: TESTNET.beacon, coins: [...QUICK_COINS] };
console.log(`program ${hash}\n`, made);
if (!process.argv.includes("--send")) {
  console.log("Nothing was sent. Add --send to deploy it.");
  process.exit(0);
}

const quick = await deployOne(identity("agon-deployer"), "quick", file, [addr(made.token), addr(made.feed), addr(made.beacon), xdr.ScVal.scvVec(made.coins.map((c) => xdr.ScVal.scvSymbol(c)))]);
const { h } = new QuickApi(undefined, quick.contract);
const said = Object.fromEntries(await Promise.all((["token", "feed", "beacon", "coins"] as const).map(async (k) => [k, await h.read(k, {})])));
if (JSON.stringify(said) !== JSON.stringify(made)) throw new Error(`${quick.contract} was made with something else: ${JSON.stringify(said)}. It isn't written down.`);
const all = Object.assign(d, { quick: { ...quick, coins: made.coins } });
deploymentSource(all as never); // throws before anything is written if a part is missing
writeDeployments(all);
console.log(`\nThe quick bout is ${quick.contract}. Next: pnpm write:deployment, pnpm extend:storage --only quick --send, pnpm verify`);
