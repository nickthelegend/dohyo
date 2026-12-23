/**
 * pnpm start: the whole of Dohyo from a fresh clone, with no .env and no keys.
 *
 * package.json installs the packages first. This builds what changed, then runs one process that serves the app,
 * sponsors fees, settles fights and plays the house bots. On the first start the server makes its own testnet accounts
 * and funds them from friendbot.
 */
import "../packages/sdk/src/old-names.ts";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCT } from "../packages/sdk/src/brand.ts";
import { portFree } from "./port.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (p: string) => join(root, p);

function newest(path: string): number {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((f) => newest(join(path, f))));
}
function build(name: string, out: string, from: string[]) {
  const built = newest(at(out));
  if (built && from.every((f) => newest(at(f)) <= built)) return;
  console.log(`Building ${name}…`);
  // Without VITE_DOHYO_SERVER the app calls the address it was served from.
  const env = { ...process.env };
  delete env.VITE_DOHYO_SERVER;
  execFileSync("pnpm", ["--filter", name, "run", "build"], { cwd: root, stdio: ["ignore", "ignore", "inherit"], env, shell: process.platform === "win32" });
}
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`${PRODUCT} needs Node 22.13 or newer. This is ${process.versions.node}.`);
  process.exit(1);
}
build("@dohyo/sdk", "packages/sdk/dist/index.js", ["packages/sdk/src", "packages/sdk/tsconfig.json"]);
build("@dohyo/web", "apps/web/dist/index.html", ["apps/web/src", "apps/web/public", "apps/web/index.html", "apps/web/vite.config.ts", "packages/sdk/src", "deployments/squads-v1.json", "deployments/script-accounts.json", "deployments/server-accounts.json"]);

const asked = Number(process.env.DOHYO_PORT ?? 5190);
let port = asked;
while (!(await portFree(port))) {
  if (process.env.DOHYO_PORT || port > asked + 20) {
    console.error(`Port ${port} is taken. Set DOHYO_PORT to a free one.`);
    process.exit(1);
  }
  port += 1;
}
process.env.DOHYO_SERVER_PORT = String(port);
process.env.DOHYO_WEB_DIST = at("apps/web/dist");
console.log(`\n  ${PRODUCT} is at  http://localhost:${port}\n  First start: the house bots get their testnet XLM from friendbot, about 20 seconds.\n  Ctrl-C stops everything.\n`);
await import("../apps/server/src/main.ts");
