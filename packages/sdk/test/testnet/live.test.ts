/** Reads the real Stellar testnet and drand; no mocks. Run with `pnpm test:testnet`. */
import { describe, expect, it } from "vitest";
import { Agon } from "../../src/agon.js";
import { recentEvents } from "../../src/events.js";
import { fetchRound } from "../../src/drand.js";

const agon = new Agon();

describe("Stellar testnet", () => {
  it("reads Agon contract events from Soroban RPC", async () => {
    const ev = await recentEvents(200);
    expect(ev.length).toBeGreaterThan(0);
    for (const e of ev) expect(e.txHash).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(ev.map((e) => e.kind))).toContain("clash");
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
