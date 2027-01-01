/**
 * Puts the Live bout's contract on testnet beside the others and records it in deployments/testnet.json.
 *
 *   pnpm deploy:live <sha256 of the wasm that was read>          says what it would do, sends nothing
 *   pnpm deploy:live <sha256> --send
 *
 * It has no owner, and neither the program, the coins nor the reporters can be changed afterwards. So it refuses any program
 * but the one named, asks every exchange for every coin first, and reads all it was made with back from testnet before it
 * writes anything down. The account that sends it has no rights afterwards: it is a new one, kept like all our script accounts.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { LIVE_COINS, LiveApi, TESTNET, type Reporter } from "../packages/sdk/src/index.ts";
import { watchAll } from "../apps/server/src/prices.ts";
import { REPORTER_KEYS, publicReporters, readReporterKeys, sameReporters } from "../apps/server/src/ticks.ts";
import { ownAccount } from "./accounts.ts";
import { addr, deployOne, struct } from "./deploy-set.ts";
import { readDeployments, wasmFile, writeDeployments } from "./lib.ts";
import { deploymentSource } from "./write-deployment.ts";

const want = process.argv[2] ?? "";
if (!/^[0-9a-f]{64}$/.test(want)) throw new Error("Which program? pnpm deploy:live <its sha256> [--send]");
const file = wasmFile("live");
const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
if (hash !== want) throw new Error(`${file} is ${hash}, not the program that was named. Build it from the commit that was read.`);
const d = readDeployments() as { live?: { contract: string } };
if (d.live) throw new Error(`The Live bout is on testnet already: ${d.live.contract}`);
const keys = readReporterKeys();
if (!keys) throw new Error(`Setup required: ${REPORTER_KEYS()} isn't there. Make it with pnpm reporter:keys`);

// A coin that an exchange doesn't have could only be missing there for ever.
const watches = watchAll();
for (const w of watches) w.start();
const until = Date.now() + 30_000;
const missing = () => watches.flatMap((w) => LIVE_COINS.filter((c) => w.shown()[c] === undefined).map((c) => `${c} on ${w.name}`));
while (missing().length && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
const none = missing();
for (const w of watches) w.stop();
if (none.length) throw new Error(`No price for ${none.join(", ")}.`);

const who = publicReporters(keys);
const named = (r: Reporter[]) => r.map((x) => `${x.name} ${Buffer.from(x.key).toString("hex")}`);
console.log(`program ${hash}\n`, { token: TESTNET.xlm, coins: LIVE_COINS, reporters: named(who) });
if (!process.argv.includes("--send")) {
  console.log("Nothing was sent. Add --send to deploy it.");
  process.exit(0);
}

const live = await deployOne(await ownAccount("scripts/deploy-live.ts"), "live", file, [
  addr(TESTNET.xlm),
  xdr.ScVal.scvVec(LIVE_COINS.map((c) => xdr.ScVal.scvSymbol(c))),
  xdr.ScVal.scvVec(who.map((r) => struct({ name: xdr.ScVal.scvSymbol(r.name), key: nativeToScVal(Buffer.from(r.key), { type: "bytes" }) }))),
]);
const api = new LiveApi(undefined, live.contract);
const [token, coins, reporters] = await Promise.all([api.h.read<string>("token", {}), api.h.read<string[]>("coins", {}), api.reporters()]);
if (token !== TESTNET.xlm || coins.join() !== LIVE_COINS.join() || !sameReporters(reporters, who)) throw new Error(`${live.contract} was made with something else. It isn't written down.`);
const all = Object.assign(d, { live: { ...live, coins, reporters: Object.fromEntries(who.map((r) => [r.name, Buffer.from(r.key).toString("hex")])) } });
deploymentSource(all as never); // throws before anything is written if a part is missing
writeDeployments(all);
console.log(`\nThe Live bout is ${live.contract}. Next: pnpm write:deployment, pnpm verify`);
process.exit(0);
