/**
 * Changes which set of contracts everything new goes to, or goes back to the one before. It adds one line to the
 * timeline in deployments/testnet.json and writes the SDK's copy; what is running on the other set ends there.
 * Then build the app, start the server again, and commit. No transaction is sent.
 *
 *   pnpm switch:contracts two
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Agon, DEPLOYED, RESOLUTION, currentSet, server, type GameSet } from "../packages/sdk/src/index.ts";
import { GAMES } from "./deploy-set.ts";
import { readDeployments, writeDeployments } from "./lib.ts";
import { OUT, deploymentSource } from "./write-deployment.ts";

/** Why this can't be done now, or null. */
export async function obstacle(to: GameSet, wasmHash: (g: (typeof GAMES)[number]) => string, from: number): Promise<string | null> {
  if (to === currentSet()) return "These are the contracts in use already.";
  for (const g of GAMES) {
    const code = createHash("sha256").update(await server.getContractWasmByContractId(to[g])).digest("hex");
    if (code !== wasmHash(g)) return `${g} at ${to[g]} doesn't run the code in deployments/testnet.json.`;
  }
  const [here, there] = [new Agon(undefined, currentSet()), new Agon(undefined, to)];
  const names = async (a: Agon) => (await a.rooms.rooms()).map((r) => `${r.id} ${r.name} ${r.market.symbol} ${r.period}`).sort().join("\n");
  if ((await names(here)) !== (await names(there))) return "The rooms on the two aren't the same.";
  // A round is looked for on the contracts in use at its bell, so nobody may have bet on a later one already.
  for (const r of await here.rooms.rooms()) {
    const period = Number(r.period);
    for (let bell = Math.ceil(from / period) * period; bell <= Date.now() / 1000 + 4 * period; bell += period) {
      const { up_pool, down_pool } = await here.rooms.round(r.id, bell);
      if (up_pool + down_pool > 0n) return `Somebody has bet on ${r.name} for ${new Date(bell * 1000).toISOString().slice(11, 16)} UTC. Try again after that bell.`;
    }
  }
  return null;
}
/** The line to add: from the next bell on. */
export const nextLine = (set: string, now = Date.now() / 1000) => ({ from: Math.ceil((now + 1) / RESOLUTION) * RESOLUTION, set });

if (process.argv[1]?.endsWith("switch-contracts.ts")) {
  const name = process.argv[2] ?? "";
  const d = readDeployments() as { sets: Record<string, Record<string, { wasmHash: string }>>; timeline: { from: number; set: string }[] };
  if (!DEPLOYED.sets[name]) throw new Error(`There is no set "${name}". There is ${Object.keys(DEPLOYED.sets).join(" and ")}.`);
  const line = nextLine(name);
  const why = await obstacle(DEPLOYED.sets[name], (g) => d.sets[name][g].wasmHash, line.from);
  if (why) throw new Error(`Nothing was changed. ${why}`);
  d.timeline.push(line);
  writeDeployments(d);
  writeFileSync(OUT, deploymentSource());
  console.log(`From ${new Date(line.from * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC on, everything new goes to "${name}". Build the app, start the server again, and commit.`);
}
