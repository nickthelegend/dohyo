/**
 * Uploads and deploys Clash, Rooms and Royale to testnet and records every
 * transaction in deployments/testnet.json (also written to the SDK).
 *
 *   pnpm build:contracts && pnpm deploy:testnet [clash rooms royale]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes, createHash } from "node:crypto";
import { Address, Operation, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/src/network.ts";
import { identity, readDeployments, submit, writeDeployments } from "./lib.ts";

const deployer = identity("agon-deployer");
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ["clash", "rooms", "royale"];
const wasmDir = fileURLToPath(new URL("../contracts/target/wasm32v1-none/release/", import.meta.url));

const feeds = xdr.ScVal.scvVec([new Address(TESTNET.feeds.crypto).toScVal(), new Address(TESTNET.feeds.fx).toScVal()]);
const args: Record<string, xdr.ScVal[]> = {
  clash: [new Address(TESTNET.xlm).toScVal(), feeds],
  rooms: [new Address(TESTNET.xlm).toScVal(), feeds],
  royale: [new Address(TESTNET.xlm).toScVal(), feeds, new Address(TESTNET.beacon).toScVal()],
};

const d = readDeployments() as Record<string, any>;
d.network = "testnet";
d.rpc = TESTNET.rpcUrl;
d.deployer = deployer.publicKey();
d.xlm = TESTNET.xlm;
d.feeds = TESTNET.feeds;
d.beacon = TESTNET.beacon;
d.contracts ??= {};
d.history ??= [];

for (const name of wanted) {
  console.log(`${name}:`);
  const wasm = readFileSync(`${wasmDir}agon_${name}.wasm`);
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  const up = await submit(deployer, Operation.uploadContractWasm({ wasm }), "upload");
  const salt = randomBytes(32);
  const dep = await submit(
    deployer,
    Operation.createCustomContract({
      address: new Address(deployer.publicKey()),
      wasmHash: Buffer.from(wasmHash, "hex"),
      salt,
      constructorArgs: args[name],
    }),
    "deploy",
  );
  const contract = Address.fromScVal(dep.returnValue!).toString();
  console.log(`  contract ${contract}`);
  if (d.contracts[name]) d.history.push({ name, ...d.contracts[name], retiredAt: new Date().toISOString() });
  d.contracts[name] = { contract, wasmHash, uploadTx: up.hash, deployTx: dep.hash, deployLedger: dep.ledger, deployedAt: new Date().toISOString() };
}
writeDeployments(d);
const sdkOut = fileURLToPath(new URL("../packages/sdk/src/deployment.ts", import.meta.url));
writeFileSync(
  sdkOut,
  `/** Written by scripts/deploy-testnet.ts. */\nexport const DEPLOYMENT = ${JSON.stringify(
    { clash: d.contracts.clash?.contract, rooms: d.contracts.rooms?.contract, royale: d.contracts.royale?.contract, deployer: d.deployer },
    null,
    2,
  )} as const;\n`,
);
console.log("wrote deployments/testnet.json and packages/sdk/src/deployment.ts");
