/** A real testnet bout against a loopback relay. No persistent server, no shared keys, no actions on other bouts. */
import "../apps/server/src/http.ts";
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { scValToNative } from "@stellar/stellar-sdk";
import { Agon, server, readBout, DEPLOYMENT, checkBout, numberAt, openGuest, statusOf, xlmBalance } from "../packages/sdk/dist/index.js";
import { Relay, visitorOf } from "../apps/server/src/relay.ts";
import { House } from "../apps/server/src/house.ts";
import { onTestnet } from "../apps/server/src/quick.ts";
import { Limits } from "../apps/server/src/social/limits.ts";
import { ownAccount, ownKeypair } from "./accounts.ts";

const name = "Ours · one-tap Quick test";
const key = ownKeypair(name);
const [payer, finisher, TALOS, MILON, ATALANTA] = await Promise.all(Array.from({ length: 5 }, () => ownAccount(name)));
const house = new House({ TALOS, MILON, ATALANTA });
house.ready = true;
const sponsor = new Relay(payer);
const limits = new Limits();
sponsor.often = (what, who) => { limits.take(what, who); return null; };
sponsor.onPlayer = (a) => house.meet(a);
const local = createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/relay/quick") return void res.writeHead(404).end();
  try {
    let body = "";
    for await (const chunk of req) body += chunk;
    const result = await sponsor.handle(JSON.parse(body), visitorOf(req.socket.remoteAddress!), true);
    res.writeHead(result.success ? 200 : 400).end(JSON.stringify(result));
  } catch (e) {
    res.writeHead(500).end(JSON.stringify({ error: (e as Error).message }));
  }
});
local.listen(0, "127.0.0.1");
await once(local, "listening");
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
  const addr = local.address();
  assert(addr && typeof addr === "object");
  console.log("Quick", DEPLOYMENT.quick, "relay", payer.publicKey(), "finisher", finisher.publicKey());
  const { sequence } = await server.getLatestLedger();
  const opened = await openGuest(`http://127.0.0.1:${addr.port}/relay/quick`, key, "XLM", 20_000_000n);
  console.log(opened);
  const { a, n } = opened;
  assert.equal(n, 1);
  const quick = new Agon().quick;
  const first = await quick.get(a, n);
  assert.equal(statusOf(first.status), "Open");
  const locked = await xlmBalance(a);
  const joined = new Promise<void>((resolve) => house.quick(first, resolve));
  let timeout: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("No house answer in a minute.")), 60_000); });
  await Promise.race([joined, late]).finally(() => clearTimeout(timeout));
  const matched = await quick.get(a, n);
  assert.equal(statusOf(matched.status), "Matched");
  assert(house.has(matched.b!));
  console.log("opponent", matched.b, "join", house.log[0]?.hash);
  // Like the browser, give any keeper already following the public contract fifteen seconds to finish.
  await pause(Math.max(0, (numberAt(matched) + 15) * 1000 - Date.now()));
  if (statusOf((await quick.get(a, n)).status) === "Matched") {
    const chain = onTestnet(finisher);
    const signature = await chain.signature(Number(matched.draw_round));
    try {
      await chain.finish({ a, n }, signature);
    } catch (e) {
      if (statusOf((await quick.get(a, n)).status) === "Matched") throw e;
      console.log("Another keeper finished first.", (e as Error).message.split("\n")[0]);
    }
  }
  const result = await quick.get(a, n);
  const events = await server.getEvents({ startLedger: sequence, filters: [{ type: "contract", contractIds: [DEPLOYMENT.quick!] }], limit: 100 });
  const payment = events.events.find((e) => scValToNative(e.topic[2]) === a && scValToNative(e.topic[1]) === "over" && Number(scValToNative(e.value).n) === n);
  assert(payment, "No payment event for this bout.");
  console.log("finish", payment.txHash);
  const checked = checkBout(await readBout(`${a}:${n}`), result);
  console.log(checked.lines.join("\n"));
  assert.equal(checked.ok, true);
  const received = (await xlmBalance(a)) - locked;
  assert.equal(received, result.winner === a ? 2n * result.stake : result.winner ? 0n : result.stake);
  console.log("Guest received", received, "stroops. Testnet balance verified.");
} finally {
  local.close();
}
