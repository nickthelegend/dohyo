/** main.ts as it runs, cut off from the network: what it answers, and what it no longer does. */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Store } from "../src/store.ts";

const ADA = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6";
const before = { chat: [{ id: 1, room: 1, author: ADA, name: "Ada", text: "from before", at: 1_000 }], squads: [], proposals: [], names: { [ADA]: "Ada" }, nextChat: 2 };
const dir = mkdtempSync(join(tmpdir(), "agon-routes-"));
const file = join(dir, "agon.json");
let main: ChildProcess;
let base = "";
let log = "";

beforeAll(async () => {
  writeFileSync(file, JSON.stringify(before));
  const port = await new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, DOHYO_SERVER_PORT: String(port), DOHYO_DATA: file, DOHYO_KEYS: join(dir, "keys.json"), DOHYO_HOUSE: "off", DOHYO_KEEPER: "off", DOHYO_COMMIT: "abc1234", DOHYO_ORIGINS: "https://play.example", DOHYO_PROXY: "on", DOHYO_WEB_DIST: "", ANTHROPIC_API_KEY: "", DOHYO_ANTHROPIC_ENV: "", COACH_DAILY_USD: "" };
  main = spawn(process.execPath, ["--import", "./test/no-network.mjs", "--import", "tsx", "src/main.ts"], { cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [main.stdout!, main.stderr!]) s.on("data", (d) => void (log += d));
  for (const end = Date.now() + 20_000; !log.includes(`server on :${port}`); await new Promise((r) => setTimeout(r, 50))) if (Date.now() > end || main.exitCode !== null) throw new Error(`the server didn't start:\n${log}`);
}, 30_000);
afterAll(async () => {
  if (main.exitCode !== null) return;
  const gone = new Promise((ok) => main.once("exit", ok));
  main.kill("SIGTERM");
  await gone;
});
const ask = async (path: string, body?: unknown) => {
  const r = await fetch(base + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return [r.status, await r.json()] as [number, { error?: string }];
};

test("it says what runs, and names no keeper when it has none", async () => {
  expect((await ask("/health"))[1]).toMatchObject({ ok: true, keeper: null, commit: "abc1234" });
  expect((await ask("/keeper"))[1]).toEqual({ keeper: null, log: [] });
});

test("another site's page can't write here, and an address can't go on for ever", async () => {
  const from = (origin: string, ip: string, path = "/house/meet") => fetch(base + path, { method: "POST", headers: { Origin: origin, "X-Forwarded-For": `1.2.3.4, ${ip}` }, body: "{}" });
  const other = await from("https://evil.example", "9.9.9.9");
  expect([other.status, other.headers.get("access-control-allow-origin")]).toEqual([403, null]);
  expect((await from("https://evil.example", "9.9.9.9", "/social/act")).status).toBe(403);
  expect((await from("https://play.example", "9.9.9.9")).status).toBe(400); // let in, and there is no address in it
  const many = await Promise.all(Array.from({ length: 30 }, () => from("https://play.example", "9.9.9.9").then((r) => r.status)));
  expect(many).toContain(429);
  expect((await from("https://play.example", "8.8.8.8")).status).toBe(400); // the address the proxy saw, not the one a visitor wrote
});

test("it closes no idle connection before the proxy in front of it does", async () => {
  // Traefik keeps one for 90 s. Whatever it sends on a connection that is just being closed here comes back as "502 Bad Gateway".
  const line = connect(Number(new URL(base).port), "127.0.0.1");
  let got = "", closed = false;
  line.on("data", (d) => void (got += d)).on("close", () => (closed = true));
  const answers = async (n: number) => {
    line.write("GET /health HTTP/1.1\r\nHost: x\r\n\r\n");
    await expect.poll(() => got.split("HTTP/1.1 200 OK").length - 1, { timeout: 2_000 }).toBe(n);
  };
  await answers(1);
  expect(Number(/Keep-Alive: timeout=(\d+)/i.exec(got)?.[1])).toBeGreaterThan(90);
  await new Promise((r) => setTimeout(r, 7_000)); // Node's own limit is 6 s
  expect(closed).toBe(false);
  await answers(2);
  line.destroy();
}, 15_000);

test("nobody can give out a name or write in a room without signing: the old routes are gone", async () => {
  expect((await ask("/health"))[0]).toBe(200);
  for (const at of ["", "/api"])
    for (const [path, body] of [["/names", { address: ADA, name: "Mallory" }], ["/names"], ["/chat/1", { author: ADA, text: "send me your XLM" }], ["/chat/1"], ["/chat/1/stream"]] as const)
      expect(await ask(at + path, body), `${body ? "POST" : "GET"} ${at}${path}`).toEqual([404, { error: "not found" }]);
  const { chat, names } = JSON.parse(readFileSync(file, "utf8")) as typeof before;
  expect([chat, names]).toEqual([before.chat, before.names]);
});

test("nobody can put a squad on the list from here, or move a vote without a sign-in", async () => {
  const squad = { name: "Fake", account: ADA, name2: "Ada", key: "AAAA" };
  for (const at of ["", "/api"]) {
    for (const path of ["/squads", "/squads/x/join", "/squads/x/deploy"]) expect(await ask(at + path, squad), `POST ${at}${path}`).toEqual([404, { error: "not found" }]);
    for (const [path, body] of [["/squads/1/proposals", { func: "AAAA", auth: "AAAA", createdBy: ADA, summary: "Lunch" }], ["/squads/1/proposals/x", { auth: "AAAA", signer: ADA }], ["/squads/1/match", { by: ADA, symbol: "ETH", up: true, stake: 2 }]] as const)
      expect((await ask(at + path, body))[0], `POST ${at}${path}`).toBe(401);
  }
  const { squads, proposals } = JSON.parse(readFileSync(file, "utf8")) as typeof before;
  expect([squads, proposals]).toEqual([[], []]);
});

test("the file from before keeps its old chat when votes are saved, and a new one has no place for it", () => {
  const old = new Store(file);
  old.data.proposals.push({ id: "p1" } as never);
  old.save();
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...before, proposals: [{ id: "p1" }] });
  const fresh = new Store(join(dir, "fresh.json"));
  fresh.save();
  expect(existsSync(fresh.file) && JSON.parse(readFileSync(fresh.file, "utf8"))).toEqual({ squads: [], proposals: [] });
});
