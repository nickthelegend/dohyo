/** Reads the real Stellar testnet and drand; no mocks. Run with `pnpm test:testnet`. */
import { describe, expect, it } from "vitest";
import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Agon } from "../../src/agon.js";
import { contractFor } from "../../src/sets.js";
import { recentEvents } from "../../src/events.js";
import { fetchRound } from "../../src/drand.js";
import { TESTNET } from "../../src/network.js";

const agon = new Agon();

describe("Stellar testnet", () => {
  // Soroban RPC keeps events for a limited window (about a day on testnet), so a quiet
  // day returns none. The query itself must work, and every event it returns must parse.
  it("queries Agon contract events in Soroban RPC's retention window", async () => {
    const ev = await recentEvents(200);
    expect(Array.isArray(ev)).toBe(true);
    for (const e of ev) {
      expect(e.txHash).toMatch(/^[0-9a-f]{64}$/);
      expect(["clash", "room", "royale", "season", "squad"]).toContain(e.kind);
    }
    console.info(`${ev.length} Agon contract events in the RPC window`);
  }, 60_000);
  // Horizon keeps full history: the clash #4 settle is a call to Agon's Clash contract.
  it("finds the clash #4 settle call to the Clash contract on Horizon", async () => {
    const tx = "a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece";
    const res = await fetch(`${TESTNET.horizonUrl}/transactions/${tx}/operations`);
    expect(res.ok).toBe(true);
    const op = ((await res.json()) as { _embedded: { records: { transaction_successful: boolean; parameters: { value: string }[] }[] } })._embedded.records[0];
    expect(op.transaction_successful).toBe(true);
    const [target, fn, id] = op.parameters.map((p) => xdr.ScVal.fromXDR(p.value, "base64"));
    expect(Address.fromScVal(target).toString()).toBe(contractFor("clash", 4));
    expect(scValToNative(fn)).toBe("settle");
    expect(scValToNative(id)).toBe(4n);
  }, 60_000);
  it("reads two Reflector XLM prices five minutes apart", async () => {
    const h = await agon.oracle.history({ feed: 0, symbol: "XLM" }, 2);
    expect(h.length).toBeGreaterThanOrEqual(2);
    expect(h[0].price).toBeGreaterThan(0n);
    expect(Number(h[0].timestamp) - Number(h[1].timestamp)).toBe(300);
  }, 60_000);
  it("reads a settled clash with a winner", async () => {
    const c = await agon.clash.get(4n);
    expect(c.winner).toBeTruthy();
  }, 60_000);
});

describe("drand quicknet", () => {
  it("fetches and BLS-verifies the round Royale #2 was dealt from", async () => {
    const r = await fetchRound(34906014);
    expect(r.round).toBe(34906014);
  }, 60_000);
});
