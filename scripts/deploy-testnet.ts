/**
 * Uploads and deploys the Agon contracts to testnet and records every
 * transaction in deployments/testnet.json (also written to the SDK).
 *
 *   pnpm build:contracts && pnpm deploy:testnet [clash rooms royale season squads]
 *
 * Season reads the Clash and Royale contracts deployed at that moment; Squads
 * takes over the older squads in deployments/squads-v1.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes, createHash } from "node:crypto";
import { Address, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/src/network.ts";
import { identity, readDeployments, submit, writeDeployments } from "./lib.ts";

const NAMES = ["clash", "rooms", "royale", "season", "squads"] as const;
const WEEK = 604_800n;
const deployer = identity("agon-deployer");
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : [...NAMES];
const wasmDir = fileURLToPath(new URL("../contracts/target/wasm32v1-none/release/", import.meta.url));

const feeds = xdr.ScVal.scvVec([new Address(TESTNET.feeds.crypto).toScVal(), new Address(TESTNET.feeds.fx).toScVal()]);
const addr = (a: string) => new Address(a).toScVal();
/** Contract struct values are maps with their field names sorted. */
const struct = (o: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: o[k] })));
const str = (s: string) => xdr.ScVal.scvString(s);

function olderSquads(): xdr.ScVal {
  const file = JSON.parse(readFileSync(new URL("../deployments/squads-v1.json", import.meta.url), "utf8")) as {
    squads: { name: string; vault: string; createdAt: number; members: { address: string; name: string; publicKey: string; credentialId: string }[] }[];
  };
  return xdr.ScVal.scvVec(
    file.squads.map((s) =>
      struct({
        name: str(s.name),
        vault: addr(s.vault),
        created_at: nativeToScVal(BigInt(Math.floor(s.createdAt / 1000)), { type: "u64" }),
        members: xdr.ScVal.scvVec(
          s.members.map((m) =>
            struct({ address: addr(m.address), name: str(m.name), key: xdr.ScVal.scvBytes(Buffer.concat([Buffer.from(m.publicKey, "hex"), Buffer.from(m.credentialId, "base64url")])) }),
          ),
        ),
      }),
    ),
  );
}

/** Built when its turn comes, so Season and Squads see the Clash and Royale ids just deployed. */
const args: Record<(typeof NAMES)[number], () => xdr.ScVal[]> = {
  clash: () => [addr(TESTNET.xlm), feeds],
  rooms: () => [addr(TESTNET.xlm), feeds],
  royale: () => [addr(TESTNET.xlm), feeds, addr(TESTNET.beacon)],
  season: () => [addr(TESTNET.xlm), addr(d.contracts.clash.contract), addr(d.contracts.royale.contract), nativeToScVal(WEEK, { type: "u64" })],
  squads: () => [
    addr(TESTNET.xlm),
    addr(d.contracts.clash.contract),
    struct({
      account_wasm: xdr.ScVal.scvBytes(Buffer.from(TESTNET.oz.accountWasmHash, "hex")),
      webauthn: addr(TESTNET.oz.webauthnVerifier),
      ed25519: addr(TESTNET.oz.ed25519Verifier),
      policy: addr(TESTNET.oz.thresholdPolicy),
    }),
    olderSquads(),
  ],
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

for (const name of wanted as (typeof NAMES)[number][]) {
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
      constructorArgs: args[name](),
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
    { ...Object.fromEntries(NAMES.map((n) => [n, d.contracts[n]?.contract])), deployer: d.deployer },
    null,
    2,
  )} as const;\n`,
);
console.log("wrote deployments/testnet.json and packages/sdk/src/deployment.ts");
