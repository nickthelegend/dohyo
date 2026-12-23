/**
 * Runs a browser test on the finished page at its real address, before it is there: this computer answers for that
 * address, in the test's own Chrome only. So a passkey, the server's list of allowed pages and every link see the
 * address they will see online.
 *
 *   bash deploy/page.sh <page-dir>
 *   npx tsx e2e/as-online.ts <page-dir> [--server=<port>] -- npx tsx e2e/alone.ts
 *
 * --server: this computer answers for the server's address too, with the one on that port behind it. Without it the
 * page talks to the real server.
 *
 * What it switches off: nobody but the owner of an address gets a certificate for it, so this makes its own, and Chrome
 * is told to take exactly that one. So the run says nothing about the real certificate, nor about Vercel.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import type { RequestListener } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageOf, proxyTo } from "./page-server.ts";

const PAGE = "dohyo-stellar.vercel.app";
const SERVER = "dohyo-api.201-18-198-162.sslip.io";
const cut = process.argv.indexOf("--");
const [dir, ...flags] = process.argv.slice(2, cut);
const command = process.argv.slice(cut + 1);
if (cut < 0 || !dir || !command.length) throw new Error("usage: tsx e2e/as-online.ts <page-dir> [--server=<port>] -- <command>");
const local = Number(flags.find((f) => f.startsWith("--server="))?.slice(9)) || null;

const made = mkdtempSync(join(tmpdir(), "dohyo-as-online-"));
const [key, cert] = [join(made, "key.pem"), join(made, "cert.pem")];
execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=Dohyo test", "-addext", `subjectAltName=DNS:${PAGE},DNS:${SERVER}`, "-keyout", key, "-out", cert], { stdio: "ignore" });
const tls = { key: readFileSync(key), cert: readFileSync(cert) };
const pin = createHash("sha256").update(new X509Certificate(tls.cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");

const servers: Server[] = [];
const rules: string[] = [];
async function answerFor(host: string, handler: RequestListener) {
  const s = createServer(tls, handler);
  await new Promise<void>((ok, no) => s.once("error", no).listen(0, "127.0.0.1", ok));
  servers.push(s);
  rules.push(`MAP ${host}:443 127.0.0.1:${(s.address() as AddressInfo).port}`);
}
await answerFor(PAGE, pageOf(dir));
if (local) await answerFor(SERVER, proxyTo(local));

const run = spawn(command[0], command.slice(1), {
  stdio: "inherit",
  env: {
    ...process.env,
    DOHYO_WEB: `https://${PAGE}`,
    DOHYO_SERVER: local ? `http://127.0.0.1:${local}` : `https://${SERVER}`, // for what the test itself asks, outside the browser
    DOHYO_CHROME_ARGS: JSON.stringify([`--host-resolver-rules=${rules.join(", ")}`, `--ignore-certificate-errors-spki-list=${pin}`]),
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${new URL("./as-online-chrome.mjs", import.meta.url).href}`,
  },
});
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => run.kill(s));
run.once("exit", (code) => {
  for (const s of servers) (s.closeAllConnections(), s.close());
  process.exit(code ?? 1);
});
