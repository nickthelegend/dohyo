/** What a server that anybody can reach allows one address: how often, how many at once, and from which page. */
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { Address, Keypair, rpc, xdr } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { TESTNET } from "@dohyo/sdk";
import { isLocal, mayWrite } from "../src/origins.ts";
import { Relay, visitorOf } from "../src/relay.ts";
import { Limits, type LimitKind } from "../src/social/limits.ts";

const PAGE = "https://play.example";
const asks = (method: string, origin?: string, more: Record<string, string> = {}) => ({ method, headers: { host: "api.example", ...(origin ? { origin } : {}), ...more } });

test("only the named page may write, and every page may read", () => {
  const ok = (r: ReturnType<typeof asks>, visitor = "9.9.9.9", env: string | undefined = PAGE) => mayWrite(r, visitor, env);
  expect(ok(asks("POST", PAGE))).toBe(true);
  expect(ok(asks("POST", "https://api.example"))).toBe(true); // a page from this very server
  expect(ok(asks("POST"))).toBe(true); // no browser
  for (const other of ["https://evil.example", "http://play.example", "https://play.example.evil.example", "null"]) {
    expect(ok(asks("POST", other)), other).toBe(false);
    expect(ok(asks("OPTIONS", other, { "access-control-request-method": "POST" })), other).toBe(false);
    expect(ok(asks("OPTIONS", other, { "access-control-request-method": "GET" })), other).toBe(true);
    expect(ok(asks("GET", other)), other).toBe(true);
    expect(ok(asks("POST", other), "9.9.9.9", ""), other).toBe(true); // nothing is named
  }
  expect(ok(asks("POST", "http://localhost:5190"), "127.0.0.1")).toBe(true);
});

test("the limits for strangers leave this computer alone, and nobody else", () => {
  for (const me of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect(isLocal(visitorOf(me)), me).toBe(true);
  for (const other of ["9.9.9.9", "10.0.0.2", "172.17.0.1", "2001:db8::1", "::ffff:9.9.9.9"]) expect(isLocal(visitorOf(other)), other).toBe(false);
});

test("an address sends so many, makes so many accounts, and gets more with time", () => {
  const l = new Limits();
  const may = (kind: LimitKind, who: string, now: number) => {
    try {
      l.take(kind, who, now);
      return true;
    } catch {
      return false;
    }
  };
  const count = (kind: LimitKind, who: string, now: number) => Array.from({ length: 100 }, () => may(kind, who, now)).filter(Boolean).length;
  expect(count("send", "a", 0)).toBe(40);
  expect(count("send", "b", 0)).toBe(40);
  expect(count("send", "a", 60_000)).toBe(4);
  expect(count("account", "a", 0)).toBe(12);
  expect(() => l.take("account", "a", 1)).toThrow("a lot of accounts here. Nothing was sent.");
  expect(count("account", "a", 3_600_000)).toBe(12);
});

const call = (func: xdr.HostFunction) => ({ func: func.toXDR("base64"), auth: [] });
const claim = call(xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(TESTNET.xlm).toScAddress(), functionName: "transfer", args: [] })));

test("whoever sends too often is told so, and nothing is sent", async () => {
  const relay = new Relay(Keypair.random(), new rpc.Server("http://127.0.0.1:9", { allowHttp: true }));
  const seen: string[][] = [];
  relay.often = (...x) => (seen.push(x), "Slow down a little.");
  expect(await relay.handle(claim, "9.9.9.9")).toEqual({ success: false, error: "Slow down a little.", code: "SLOW_DOWN" });
  expect(seen).toEqual([["send", "9.9.9.9"]]);
});

test("one address can't fill the queue the others wait in", async () => {
  const held: ServerResponse[] = [];
  const slow = createServer((_req, res) => void held.push(res));
  await new Promise<void>((ok) => slow.listen(0, "127.0.0.1", ok));
  const relay = new Relay(Keypair.random(), new rpc.Server(`http://127.0.0.1:${(slow.address() as AddressInfo).port}`, { allowHttp: true }));
  const first = Array.from({ length: 5 }, () => relay.handle(claim, "9.9.9.9"));
  await new Promise((ok) => setTimeout(ok, 50));
  expect(await relay.handle(claim, "9.9.9.9")).toMatchObject({ success: false, code: "BUSY" });
  const others = Array.from({ length: 25 }, (_, i) => relay.handle(claim, `8.8.8.${i}`));
  await new Promise((ok) => setTimeout(ok, 50));
  expect(await relay.handle(claim, "7.7.7.7")).toMatchObject({ code: "BUSY", error: expect.stringContaining("Try again in a minute") }); // thirty wait
  slow.on("request", (_req, res: ServerResponse) => void res.destroy());
  for (const r of held) r.destroy();
  for (const r of await Promise.all([...first, ...others])) expect(r).toMatchObject({ success: false, code: "ONCHAIN_FAILED" });
  expect(await relay.handle(claim, "9.9.9.9")).not.toMatchObject({ code: "BUSY" }); // everybody has left
  slow.closeAllConnections();
  await new Promise((ok) => slow.close(ok));
});
