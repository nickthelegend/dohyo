/**
 * Writes packages/sdk/src/specs.ts: the contract specs from the built wasm, so clients need no wasm fetch.
 *
 *   tsx scripts/gen-specs.ts            all of them, each has to be built
 *   tsx scripts/gen-specs.ts live       only this one, the others stay as they are
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { contract } from "@stellar/stellar-sdk";
import { SPECS } from "../packages/sdk/src/specs.ts";
import { wasmFile } from "./lib.ts";

const ALL = ["clash", "rooms", "royale", "season", "squads", "quick", "live"];
const only = process.argv.slice(2);
for (const name of only) if (!ALL.includes(name)) throw new Error(`There is no contract called ${name}.`);
const out: Record<string, string[]> = {};
for (const name of ALL) {
  if (only.length && !only.includes(name)) {
    out[name] = (SPECS as Record<string, string[]>)[name];
    continue;
  }
  const spec = contract.Spec.fromWasm(readFileSync(wasmFile(name)));
  out[name] = spec.entries.map((e) => e.toXDR("base64"));
}
// Reflector v7 (the wasm fetched from testnet into contracts/fixtures).
const reflector = contract.Spec.fromWasm(readFileSync(fileURLToPath(new URL("../contracts/fixtures/reflector.wasm", import.meta.url))));
out.reflector = reflector.entries.map((e) => e.toXDR("base64"));
writeFileSync(
  fileURLToPath(new URL("../packages/sdk/src/specs.ts", import.meta.url)),
  `/** Written by scripts/gen-specs.ts from the deployed wasm. */\nexport const SPECS: Record<"clash" | "rooms" | "royale" | "season" | "squads" | "quick" | "live" | "reflector", string[]> = ${JSON.stringify(out, null, 2)};\n`,
);
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length} entries`).join(", "));
