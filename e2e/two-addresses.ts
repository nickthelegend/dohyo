/**
 * The page on one address and its server on another, behind a proxy, as it is online. In Chrome and in WebKit: a new
 * account, signing in to the chat with the passkey, a message that the other browser gets while it watches, all of it
 * after a reload too, and a page on a third address that may read but not write. No fights and no stakes; the two new
 * accounts live on testnet.
 *
 *   bash deploy/page.sh <page-dir> http://127.0.0.1:8898
 *   AGON_WEB=http://localhost:5298 AGON_SERVER=http://127.0.0.1:8898 npx tsx e2e/two-addresses.ts <out-dir> <page-dir> [--second=chrome]
 *
 * WebKit's passkey is soft-passkey.ts, so Safari's own window for it stays for a person to try. Without a WebKit on this
 * computer (`npx playwright install webkit`), --second=chrome takes another Chrome in its place, and says nothing about Safari.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit, type Browser, type Page } from "@playwright/test";
import { noteScriptAccount } from "../scripts/lib.ts";
import { WEB, open, out, say, type, type Player } from "./players.ts";
import { virtualAuthenticator } from "./authenticator.ts";
import { freeName } from "./names.ts";
import { softPasskey } from "./soft-passkey.ts";
import { waitText } from "./wait.ts";

const page = process.argv[3];
if (!page || !existsSync(join(page, "index.html"))) throw new Error("usage: tsx e2e/two-addresses.ts <out-dir> <page-dir>");
const SERVER = process.env.AGON_SERVER ?? "http://127.0.0.1:8898";
const [WEB_PORT, PROXY_PORT] = [Number(new URL(WEB).port), Number(new URL(SERVER).port)];
const [INNER, OTHER] = [PROXY_PORT + 1, WEB_PORT + 1];
const second = process.argv.includes("--second=chrome") ? "Chrome 2" : "WebKit";
const VISITOR = "203.0.113.7"; // an address kept for examples: the server has to take us for a stranger

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`It doesn't hold: ${what}`);
  console.log(`  ✓ ${what}`);
}
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".wasm": "application/wasm" };
/** As deploy/vercel.json has it: a file if there is one, the app for every other address. */
const site = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url!, "http://x").pathname));
  const file = join(page, path);
  const real = file.startsWith(page) && existsSync(file) && statSync(file).isFile();
  if (!real && /^\/(assets|art)\//.test(path)) return void res.writeHead(404).end();
  const at = real ? file : join(page, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[extname(at)] ?? "application/octet-stream" }).end(readFileSync(at));
});
/** Adds the address it saw to whatever a visitor claims, as Traefik would replace it. */
const proxy = createServer((req, res) => {
  const on = request({ host: "127.0.0.1", port: INNER, path: req.url, method: req.method, headers: { ...req.headers, "x-forwarded-for": `1.1.1.1, ${VISITOR}` } }, (r) => {
    res.writeHead(r.statusCode!, r.headers);
    r.pipe(res);
  });
  on.on("error", () => res.destroy());
  res.on("close", () => on.destroy());
  req.pipe(on);
});
const listen = (s: Server, port: number, host: string) => new Promise<void>((ok, no) => s.once("error", no).listen(port, host, ok));

async function newcomer(browser: Browser, name: string, passkey: (p: Page) => Promise<() => number>): Promise<Player> {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  p.on("pageerror", (e) => say(name, `pageerror ${e.message}`));
  p.on("console", (m) => m.type() === "error" && say(name, `console ${m.text().slice(0, 200)} ${m.location().url}`));
  const approvals = await passkey(p);
  await p.goto(`${WEB}/me`);
  await p.getByRole("button", { name: "Pick your name" }).click();
  const called = await freeName(WEB, name);
  await p.getByLabel("Fighter name").first().fill(called);
  await p.getByRole("button", { name: /Create my passkey account/ }).first().click();
  await waitText(p, "Room wallet", 180_000);
  const address = (await p.evaluate("Object.keys(localStorage).find((k) => k.startsWith('agon:activity:C')).slice(14)")) as string;
  noteScriptAccount(address, "e2e/two-addresses.ts");
  say(called, `account ${address}`);
  return { name: called, page: p, address, approvals };
}

const root = fileURLToPath(new URL("..", import.meta.url));
const main = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
  cwd: join(root, "apps/server"),
  env: { ...process.env, AGON_KEEPER: "off", AGON_HOUSE: "off", AGON_ANTHROPIC_ENV: "", ANTHROPIC_API_KEY: "", AGON_SERVER_PORT: String(INNER), AGON_PROXY: "on", AGON_ORIGINS: WEB, AGON_COMMIT: readFileSync(join(page, "commit.txt"), "utf8").trim(), AGON_WEB_DIST: "", AGON_DATA: join(out, "server.json"), AGON_KEYS: join(out, "throwaway.json") },
  stdio: ["ignore", "inherit", "inherit"],
});
const browsers: Browser[] = [];
let failed: unknown;
try {
  await listen(site, WEB_PORT, "localhost");
  const third = createServer((q, r) => void site.emit("request", q, r));
  await listen(third, OTHER, "localhost");
  await listen(proxy, PROXY_PORT, "127.0.0.1");
  for (const end = Date.now() + 90_000; ; await new Promise((ok) => setTimeout(ok, 500))) {
    const h = await fetch(`${SERVER}/health`).then((r) => r.json() as Promise<{ starting: string | null; keeper: string | null; commit: string }>).catch(() => null);
    if (h && !h.starting) {
      check(h.keeper === null, "the server says that it has no keeper");
      check(/^[0-9a-f]{40}$/.test(h.commit), `it says which commit it runs: ${h.commit.slice(0, 7)}`);
      break;
    }
    if (Date.now() > end) throw new Error("the server didn't get ready");
  }
  const [chrome, safari] = await Promise.all([chromium.launch({ channel: "chrome", headless: true }), second === "WebKit" ? webkit.launch({ headless: true }) : chromium.launch({ channel: "chrome", headless: true })]);
  browsers.push(chrome, safari);
  const ada = await newcomer(chrome, "Ada", async (p) => {
    const { cdp } = await virtualAuthenticator(p);
    let n = 0;
    cdp.on("WebAuthn.credentialAsserted", () => void n++);
    return () => n;
  });
  const bo = await newcomer(safari, "Bo", async (p) => (await softPasskey(p)).approvals);
  for (const p of [ada, bo]) {
    await p.page.goto(`${WEB}/rooms/1`);
    await open(p);
  }
  const mark = Date.now() % 100_000;
  const reads = (p: Player, text: string) => p.page.locator(".msg", { hasText: text }).last().waitFor({ timeout: 15_000 }).then(() => true, () => false);
  await type(ada, `hello from Chrome ${mark}`);
  check(await reads(bo, `hello from Chrome ${mark}`), `${second} gets Chrome's message while it watches`);
  await type(bo, `hello from ${second} ${mark}`);
  check(await reads(ada, `hello from ${second} ${mark}`), `Chrome gets ${second}'s message while it watches`);
  for (const p of [ada, bo]) {
    const before = p.approvals();
    await p.page.reload();
    await p.page.locator(".writer textarea").waitFor({ timeout: 60_000 });
    await type(p, `${p.name} again ${mark}`);
    check(p.approvals() === before, `${p.name}'s chat is still open after a reload, without another approval`);
    await p.page.screenshot({ path: `${out}/${p === ada ? "chrome" : second.toLowerCase().replace(" ", "-")}.png` });
  }
  for (const [name, browser] of [["Chrome", chrome], [second, safari]] as const) {
    const p = await (await browser.newContext()).newPage();
    await p.goto(`http://localhost:${OTHER}/`);
    const got = await p.evaluate(
      async (server) => [
        await fetch(`${server}/health`).then((r) => r.status, () => "blocked"),
        await fetch(`${server}/house/meet`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status, () => "blocked"),
        await fetch(`${server}/house/meet`, { method: "POST", body: "{}" }).then((r) => r.status, () => "blocked"), // without asking first
      ],
      SERVER,
    );
    check(got.join() === "200,blocked,blocked", `${name}: a page on a third address may read and not write`);
  }
  third.closeAllConnections();
  third.close();
} catch (e) {
  failed = e;
  console.error((e as Error).message.slice(0, 1500));
  for (const [i, b] of browsers.entries()) for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => undefined);
} finally {
  await Promise.all(browsers.map((b) => b.close().catch(() => undefined)));
  const gone = new Promise((ok) => main.once("exit", ok));
  main.kill("SIGTERM");
  await gone;
  for (const s of [site, proxy]) (s.closeAllConnections(), s.close());
}
console.log(failed ? "FAILED" : "all of it holds");
process.exit(failed ? 1 : 0);
