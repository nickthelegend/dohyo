/**
 * Every account one of our scripts or live tests makes on testnet comes from here. The contracts there are the real
 * ones, so whatever such an account does stands on the public page. Two things have to be true before its first
 * transaction, and if one of them can't be done, this throws and nothing is sent:
 *
 * - its key is in a file outside this repository, so somebody can still play for it, settle for it or get its XLM back;
 * - its address is on the list of our own accounts, so the page can say it is no visitor.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { TESTNET, fund } from "../packages/sdk/src/index.ts";
import { SCRIPT_ACCOUNTS, noteScriptAccount, server } from "./lib.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** One file per account, readable by its owner only. DOHYO_SCRIPT_KEYS names another folder. */
const folder = () => resolve(process.env.DOHYO_SCRIPT_KEYS ?? join(homedir(), ".dohyo", "script-keys"));

/** Keeps `secret` and lists the address. `by` says who made it, and is what the list shows. Never prints the secret. */
export function keepAccount(address: string, secret: object, by: string, list = SCRIPT_ACCOUNTS): string {
  const dir = folder(), way = relative(ROOT, dir);
  if (way !== ".." && !way.startsWith(`..${sep}`)) throw new Error("DOHYO_SCRIPT_KEYS has to be a folder outside this repository.");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${address}.json`);
  // A passkey that is put back into a browser comes by here again. The first file stays.
  if (!existsSync(file)) {
    const text = JSON.stringify({ address, by, made: new Date().toISOString(), ...secret });
    writeFileSync(file, text, { mode: 0o600, flag: "wx" });
    if (readFileSync(file, "utf8") !== text) throw new Error(`the key of ${address} isn't in its file`);
  }
  const listed = () => (JSON.parse(readFileSync(list, "utf8")) as Record<string, string>)[address];
  if (!listed()) noteScriptAccount(address, by, list);
  if (!listed()) throw new Error(`${address} isn't on the list of our own accounts`);
  return address;
}

/** A new key that is kept and listed. Its account isn't on testnet yet. */
export function ownKeypair(by: string): Keypair {
  const kp = Keypair.random();
  keepAccount(kp.publicKey(), { secret: kp.secret() }, by);
  return kp;
}

/** The same, with Friendbot's XLM. */
export async function ownAccount(by: string): Promise<Keypair> {
  const kp = ownKeypair(by);
  await fund(server, TESTNET.friendbot, kp.publicKey());
  return kp;
}
