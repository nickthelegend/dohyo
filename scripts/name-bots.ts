/**
 * Registers the house bots on a Season contract that nobody uses yet, before the switch to it. A fight of theirs that
 * somebody scored first would give them points, and the contract then refuses the registration until that week is
 * closed. The server does the same at its start, but only on the contracts in use, so after the switch.
 *
 *   pnpm name:bots two             print who is registered there, send nothing
 *   pnpm name:bots two --send      register whoever is missing or has another name there
 *
 * It signs with the server's own keys (DOHYO_KEYS, or apps/server/data/keys.json) and never prints them.
 */
import { oldNames } from "../packages/sdk/src/old-names.ts";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEPLOYED, SeasonApi, sendWithKeypair } from "../packages/sdk/dist/index.js";
import { BOTS } from "../apps/server/src/house.ts";
import { loadKeys } from "../apps/server/src/keys.ts";

const set = DEPLOYED.sets[process.argv[2] ?? ""];
if (!set) throw new Error(`Which set? There is ${Object.keys(DEPLOYED.sets).join(" and ")}. A new one is known here after pnpm write:deployment and pnpm --filter @dohyo/sdk run build.`);
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const envFile = at("../apps/server/.env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
  oldNames();
}
const file = process.env.DOHYO_KEYS ?? at("../apps/server/data/keys.json");
if (!existsSync(file) && !BOTS.every(([, role]) => process.env[`DOHYO_${role}_SECRET`])) throw new Error(`Setup required: the server's keys aren't at ${file}. Set DOHYO_KEYS to where they are.`);

const accounts = JSON.parse(readFileSync(at("../deployments/server-accounts.json"), "utf8")) as Record<string, string>;
const keys = loadKeys(file);
for (const [name, role] of BOTS) if (keys[role].publicKey() !== accounts[role.toLowerCase()]) throw new Error(`The key for ${name} isn't the one of the account in deployments/server-accounts.json. Nothing was sent.`);

const names = await new SeasonApi(undefined, set).houseNames(BOTS.map(([, role]) => keys[role].publicKey()));
for (const [i, [name, role]] of BOTS.entries()) {
  const who = keys[role].publicKey();
  if (names[i] === name) console.log(`${who} is registered as ${name}`);
  else if (!process.argv.includes("--send")) console.log(`${who} is ${names[i] ? `registered as ${names[i]}` : "not registered"}. With --send it becomes ${name}.`);
  else {
    const api = new SeasonApi(who, set);
    const { hash } = await sendWithKeypair(api.h, await api.declareHouse(who, name), keys[role]);
    console.log(`${who} is now registered as ${name}: ${hash}`);
  }
}
