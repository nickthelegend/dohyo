/** main.ts as it runs in production, on a free port with files of its own, for the tests that go the whole way. */
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SocialClient, TESTNET, hostCall, memorySessions, ruleIdsFor, server } from "@dohyo/sdk";
import { xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import type { RelayResult } from "../../src/relay.ts";
import { ourKey, type ScriptPasskey } from "./script-account.ts";

export const SITE = "http://localhost:5190";
/** Something in the key's place, no amount to spend, and an address where nothing listens. */
const COACH = { ANTHROPIC_API_KEY: "not-a-key", DOHYO_ANTHROPIC_ENV: "", COACH_DAILY_USD: "", ANTHROPIC_BASE_URL: "http://127.0.0.1:9" };

const free = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });

export class App {
  base = "";
  log = "";
  private stopIt = async () => {};

  /** The house bots and the keeper are off, because another server may be running them. `old` is the JSON file from before. */
  async start(old?: unknown): Promise<this> {
    const dir = mkdtempSync(join(tmpdir(), "agon-main-"));
    if (old) writeFileSync(join(dir, "agon.json"), JSON.stringify(old));
    const port = await free();
    this.base = `http://127.0.0.1:${port}`;
    // Its own accounts get XLM on testnet, and its folder is gone after the test. So their keys come from outside.
    const keys = Object.fromEntries(["RELAYER", "KEEPER", "QUICK", "WEB_AUTH"].map((role) => [`DOHYO_${role}_SECRET`, ourKey().secret()]));
    const env = { ...process.env, ...keys, DOHYO_SERVER_PORT: String(port), DOHYO_DATA: join(dir, "agon.json"), DOHYO_KEYS: join(dir, "keys.json"), DOHYO_HOUSE: "off", DOHYO_KEEPER: "off", DOHYO_WEB_DIST: "", ...COACH };
    const main = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], { cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", "pipe", "pipe"] });
    for (const s of [main.stdout!, main.stderr!]) s.on("data", (d) => void (this.log += d));
    this.stopIt = async () => {
      if (main.exitCode !== null) return;
      const gone = new Promise((ok) => main.once("exit", ok));
      main.kill("SIGTERM");
      await gone;
    };
    return this;
  }
  stop() {
    return this.stopIt();
  }
  async until<T>(what: string, fn: () => Promise<T | undefined | false> | T | undefined | false, ms = 60_000): Promise<T> {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
      const v = await fn();
      if (v) return v;
    }
    throw new Error(`waited ${ms / 1000} s for ${what}. The server said:\n${this.log.slice(-2_000)}`);
  }
  client(fetcher?: typeof fetch) {
    return new SocialClient({ server: this.base, sessions: memorySessions(), origin: SITE, ...(fetcher ? { fetch: fetcher } : {}) });
  }
  /** Signs a call with a passkey and sends it through the relay, as the app does. */
  async relay(passkey: ScriptPasskey, tx: { built?: Parameters<typeof hostCall>[0] }): Promise<RelayResult> {
    const c = hostCall(tx.built!);
    const expiration = (await server.getLatestLedger()).sequence + 60;
    // One rule for the call and one for the transfer under it.
    const sign = (a: string) => signAuthEntryWithSigners(a, [passkey.at(SITE)], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: ruleIdsFor(xdr.SorobanAuthorizationEntry.fromXDR(a, "base64"), 0), expiration });
    const r = await fetch(`${this.base}/relay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ func: c.func, auth: await Promise.all(c.auth.map(sign)) }) });
    return (await r.json()) as RelayResult;
  }
}
