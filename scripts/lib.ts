/** Script helpers: identities from the stellar CLI keystore, submit + wait. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair, TransactionBuilder, rpc, xdr, BASE_FEE, Operation } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/src/network.ts";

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
  const account = await server.getAccount(kp.publicKey());
  let tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(op)
    .setTimeout(120)
    .build();
  tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label}: send failed ${JSON.stringify(sent.errorResult)}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
  if (res.status !== "SUCCESS") throw new Error(`${label}: ${res.status} ${sent.hash}`);
  console.log(`  ${label}: ${sent.hash} (ledger ${res.ledger})`);
  return { hash: sent.hash, ledger: res.ledger, returnValue: (res as rpc.Api.GetSuccessfulTransactionResponse).returnValue };
}

export const DEPLOYMENTS = fileURLToPath(new URL("../deployments/testnet.json", import.meta.url));

export function readDeployments(): Record<string, unknown> {
  return existsSync(DEPLOYMENTS) ? JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) : {};
}

export function writeDeployments(d: Record<string, unknown>) {
  writeFileSync(DEPLOYMENTS, JSON.stringify(d, null, 2) + "\n");
}

const SCRIPT_ACCOUNTS = fileURLToPath(new URL("../deployments/script-accounts.json", import.meta.url));

/** Remembers an account one of our scripts made, so the app labels it "script" instead of passing it off as a player. */
export function noteScriptAccount(address: string, by: string) {
  const all = JSON.parse(readFileSync(SCRIPT_ACCOUNTS, "utf8")) as Record<string, string>;
  all[address] = by;
  writeFileSync(SCRIPT_ACCOUNTS, JSON.stringify(all, null, 2) + "\n");
}

export { Operation };
