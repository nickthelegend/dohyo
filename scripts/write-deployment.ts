/**
 * Writes packages/sdk/src/deployment.ts from deployments/testnet.json, which is the one place that says which contracts
 * are in use. To go back to older ones, add a line to its `timeline` and run this.
 *
 *   pnpm write:deployment
 *
 * DOHYO_DEPLOYMENT=rehearsal takes deployments/rehearsal.json instead, for trying a change of contracts on testnet with
 * addresses of its own (e2e/rehearsal.ts). Nobody else sets that, and a unit test fails if its result is ever committed.
 */
import "../packages/sdk/src/old-names.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEPLOYMENTS = fileURLToPath(new URL(`../deployments/${process.env.DOHYO_DEPLOYMENT === "rehearsal" ? "rehearsal" : "testnet"}.json`, import.meta.url));
export const OUT = fileURLToPath(new URL("../packages/sdk/src/deployment.ts", import.meta.url));
const GAMES = ["clash", "rooms", "royale", "season"] as const;

interface File {
  deployer: string;
  sets: Record<string, Record<(typeof GAMES)[number], { contract: string }> & { firstClash: number; firstRoyale: number }>;
  timeline: { from: number; set: string }[];
  squads: { contract: string };
  quick?: { contract: string };
  /** Missing until the Live bout is on testnet. Then nothing offers one. */
  live?: { contract: string };
}
export function deploymentSource(d = JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) as File): string {
  const sets = Object.fromEntries(Object.entries(d.sets).map(([name, s]) => [name, { ...Object.fromEntries(GAMES.map((g) => [g, s[g].contract])), firstClash: s.firstClash, firstRoyale: s.firstRoyale }]));
  const data = { sets, timeline: d.timeline, squads: d.squads.contract, ...(d.quick ? { quick: d.quick.contract } : {}), ...(d.live ? { live: d.live.contract } : {}), deployer: d.deployer };
  return `/** Written from ${DEPLOYMENTS.replace(/^.*\/(?=deployments\/)/, "")} by scripts/write-deployment.ts. */\nimport type { Deployed } from "./sets.js";\n\nexport const DEPLOYED: Deployed = ${JSON.stringify(data, null, 2)};\n`;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  writeFileSync(OUT, deploymentSource());
  console.log("wrote packages/sdk/src/deployment.ts");
}
