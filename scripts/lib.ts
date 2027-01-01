/** Script helpers: identities from the stellar CLI keystore, submit + wait. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Address, Keypair, Operation, StrKey, TransactionBuilder, hash, rpc, xdr } from "@stellar/stellar-sdk";
import { INCLUSION_FEE, TESTNET, pay } from "../packages/sdk/src/index.ts";
import { DEPLOYMENTS } from "./write-deployment.ts";

export const server = new rpc.Server(TESTNET.rpcUrl);

/** Loads a CLI identity's key without printing it. */
export function identity(name: string): Keypair {
  const secret = execFileSync("stellar", ["keys", "show", name], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, STELLAR_NO_UPDATE_CHECK: "1" },
  }).trim().split("\n").pop()!.trim();
  return Keypair.fromSecret(secret);
}

export interface Submitted {
  hash: string;
  ledger: number;
  returnValue?: xdr.ScVal;
}

export async function submit(kp: Keypair, op: xdr.Operation, label: string): Promise<Submitted> {
  const make = async () => {
    const tx = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase })
      .addOperation(op)
      .setTimeout(120)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${label}: ${(sim as rpc.Api.SimulateTransactionErrorResponse).error}`);
    return { tx, sim };
  };
  const { hash, got } = await pay(server, kp, make);
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${label}: ${got.status} ${hash}`);
  console.log(`  ${label}: ${hash} (ledger ${got.ledger})`);
  return { hash, ledger: got.ledger, returnValue: got.returnValue };
}

/** A built contract, wherever Cargo was told to put it. The last two were written after the game got its new name. */
export const wasmFile = (name: string) => `${process.env.CARGO_TARGET_DIR ?? fileURLToPath(new URL("../contracts/target", import.meta.url))}/wasm32v1-none/release/${["quick", "live"].includes(name) ? "dohyo" : "agon"}_${name}.wasm`;


export function readDeployments(): Record<string, unknown> {
  return existsSync(DEPLOYMENTS) ? JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) : {};
}

export function writeDeployments(d: Record<string, unknown>) {
  writeFileSync(DEPLOYMENTS, JSON.stringify(d, null, 2) + "\n");
}

export const SCRIPT_ACCOUNTS = fileURLToPath(new URL("../deployments/script-accounts.json", import.meta.url));

/** Remembers an account one of our scripts made, so the app labels it "script" instead of passing it off as a player. New accounts come from accounts.ts. */
export function noteScriptAccount(address: string, by: string, list = SCRIPT_ACCOUNTS) {
  const all = JSON.parse(readFileSync(list, "utf8")) as Record<string, string>;
  all[address] = by;
  writeFileSync(list, JSON.stringify(all, null, 2) + "\n");
}

/**
 * The address a passkey account will have, known as soon as there is a passkey: the app's kit deploys every account from
 * one shared deployer (public by design), with the passkey's id as the salt. Our live tests deploy theirs themselves.
 */
export function passkeyAddress(credentialId: Uint8Array, deployer?: string): string {
  const sha = (b: Uint8Array) => hash(Buffer.from(b));
  const shared = () => Keypair.fromRawEd25519Seed(sha(Buffer.from("openzeppelin-smart-account-kit"))).publicKey();
  const from = new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer ?? shared()).toScAddress(), salt: sha(credentialId) });
  const id = new xdr.HashIdPreimageContractId({ networkId: sha(Buffer.from(TESTNET.passphrase)), contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(from) });
  return StrKey.encodeContract(sha(xdr.HashIdPreimage.envelopeTypeContractId(id).toXDR()));
}

export { Operation };
