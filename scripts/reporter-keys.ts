/**
 * Makes the keys of the three reporters of the Live bout, if there are none yet, and says their names and public keys.
 * They are in one file outside this repository that only its owner can read: ~/.dohyo/reporters.json, or what
 * DOHYO_REPORTER_KEYS names. The contract keeps the public keys for ever, so a new file needs a new contract.
 *
 *   pnpm reporter:keys
 */
import { REPORTER_KEYS, makeReporterKeys } from "../apps/server/src/ticks.ts";

const keys = makeReporterKeys();
console.log(`${REPORTER_KEYS()}, readable by its owner only`);
for (const [name, key] of Object.entries(keys)) console.log(`  ${name.padEnd(7)} ${key.publicKey()}`);
