/** Writes packages/sdk/src/specs.ts: the contract specs from the built wasm, so clients need no wasm fetch. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { contract } from "@stellar/stellar-sdk";

const dir = fileURLToPath(new URL("../contracts/target/wasm32v1-none/release/", import.meta.url));
const out: Record<string, string[]> = {};
for (const name of ["clash", "rooms", "royale", "season", "squads"]) {
  const spec = contract.Spec.fromWasm(readFileSync(`${dir}agon_${name}.wasm`));
  out[name] = spec.entries.map((e) => e.toXDR("base64"));
}
// Reflector v7 (the wasm fetched from testnet into contracts/fixtures).
const reflector = contract.Spec.fromWasm(readFileSync(fileURLToPath(new URL("../contracts/fixtures/reflector.wasm", import.meta.url))));
out.reflector = reflector.entries.map((e) => e.toXDR("base64"));
writeFileSync(
  fileURLToPath(new URL("../packages/sdk/src/specs.ts", import.meta.url)),
  `/** Written by scripts/gen-specs.ts from the deployed wasm. */\nexport const SPECS: Record<"clash" | "rooms" | "royale" | "season" | "squads" | "reflector", string[]> = ${JSON.stringify(out, null, 2)};\n`,
);
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length} entries`).join(", "));
