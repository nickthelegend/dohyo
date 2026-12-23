/** The rule against ties at the relay. The calls are real ones and the prices a real day; which fight has which coin is given. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Address, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { DEPLOYMENT, STILL_FOR, type Day } from "@dohyo/sdk";
import { Stillness, type Chain } from "../src/still.ts";

const file = JSON.parse(readFileSync(new URL("../../../packages/sdk/test/fixtures/reflector-day.json", import.meta.url), "utf8")) as { from: number; step: number; prices: Record<string, (string | null)[]> };
const days = new Map<string, Day>(Object.entries(file.prices).map(([s, l]) => [s, new Map(l.flatMap((p, i) => (p ? [[file.from + i * file.step, BigInt(p)] as const] : [])))]));
const T0 = 1_798_000_000;

const me = new Address(StrKey.encodeContract(hash(Buffer.from("a player")))).toScVal();
const num = (n: number | bigint, type: "u32" | "u64" | "i128") => nativeToScVal(n, { type });
const none = xdr.ScVal.scvVoid();
const struct = (o: Record<string, xdr.ScVal>) => xdr.ScVal.scvMap(Object.entries(o).map(([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })));
const market = (symbol: string, feed: number) => struct({ feed: num(feed, "u32"), symbol: xdr.ScVal.scvSymbol(symbol) });
const side = (symbol: string, feed: number, up = true) => struct({ market: market(symbol, feed), up: xdr.ScVal.scvBool(up) });
const call = (contract: string, fn: string, args: xdr.ScVal[]) => xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: fn, args }));
const open = (a: xdr.ScVal, b: xdr.ScVal, rounds: number) => call(DEPLOYMENT.clash, "open", [me, a, b, num(20_000_000n, "i128"), num(1_798_000_200, "u64"), num(rounds, "u32"), none]);
const join = (id: number, s: xdr.ScVal) => call(DEPLOYMENT.clash, "join", [num(id, "u64"), me, s]);
const bet = (room: number) => call(DEPLOYMENT.rooms, "bet", [me, num(room, "u32"), num(1_798_000_200, "u64"), xdr.ScVal.scvBool(true), num(10_000_000n, "i128")]);

const [XLM, BTC, XAU, EUR, GBP] = [side("XLM", 0), side("BTC", 0, false), side("XAU", 1), side("EUR", 1), side("GBP", 1, false)];

function rule(more: Partial<Chain> = {}, clock = { s: T0 }) {
  const reads: string[] = [];
  const chain: Chain = {
    days: async () => days,
    clash: async (id) => (reads.push(`clash ${id}`), id === 1n ? { a: "XAU", free: false, rounds: 1 } : id === 2n ? { a: "EUR", free: true, rounds: 1 } : null),
    room: async (id) => (reads.push(`room ${id}`), id === 1 ? { symbol: "BTC", rounds: 1 } : id === 2 ? { symbol: "XAU", rounds: 12 } : null),
    ...more,
  };
  return { still: new Stillness(chain, () => clock.s * 1000), reads, clock };
}

describe("with today's measurement", () => {
  it("opens fights on coins, and gold or a currency against one", async () => {
    const { still } = rule();
    await still.refresh();
    for (const f of [open(XLM, side("XLM", 0, false), 1), open(XLM, BTC, 12), open(XAU, BTC, 1), open(XLM, none, 1), open(EUR, GBP, 2)]) expect(await still.refusal(f)).toBeNull();
  });
  it("refuses gold up or down, two currencies that rarely differ, and a stable coin, in a finished sentence", async () => {
    const { still } = rule();
    await still.refresh();
    expect(await still.refusal(open(XAU, side("XAU", 1, false), 12))).toBe("Gold hardly moves today: a fight of 60 minutes on it would often tie. Pick another coin. Nothing was sent.");
    expect(await still.refusal(open(XAU, none, 1))).toMatch(/^Gold hardly moves today/);
    expect(await still.refusal(open(EUR, GBP, 1))).toBe("Euro against British pound hardly moves today: a fight of 5 minutes on it would often tie. Pick one of 10 minutes, or another coin. Nothing was sent.");
    expect(await still.refusal(open(side("USDT", 0), BTC, 1))).toBe("USDT isn't one of the coins here. Nothing was sent.");
  });
  it("never turns away whoever takes a corner that was already chosen, and judges only a choice left to them", async () => {
    const { still } = rule();
    await still.refresh();
    expect(await still.refusal(join(1, side("XAU", 1, false)))).toBeNull();
    expect(await still.refusal(join(2, BTC))).toBeNull();
    expect(await still.refusal(join(2, side("EUR", 1, false)))).toMatch(/^Euro hardly moves today/);
    expect(await still.refusal(join(404, BTC))).toBeNull();
  });
  it("takes bets and opens rooms on what moves, and reads each room once", async () => {
    const { still, reads } = rule();
    await still.refresh();
    expect(await still.refusal(bet(1))).toBeNull();
    expect(await still.refusal(bet(1))).toBeNull();
    expect(await still.refusal(bet(2))).toMatch(/^Gold hardly moves today: a fight of 60 minutes/);
    expect(reads).toEqual(["room 1", "room 2"]);
    const room = (m: xdr.ScVal) => call(DEPLOYMENT.rooms, "create_room", [me, xdr.ScVal.scvString("A room"), m, num(300, "u64")]);
    expect(await still.refusal(room(market("ETH", 0)))).toBeNull();
    expect(await still.refusal(room(market("CAD", 1)))).toMatch(/^Canadian dollar hardly moves today/);
  });
  it("leaves every other call alone, without a read", async () => {
    const { still, reads } = rule();
    await still.refresh();
    for (const f of [call(DEPLOYMENT.clash, "settle", [num(1, "u64")]), call(DEPLOYMENT.clash, "cancel", [num(1, "u64")]), call(DEPLOYMENT.rooms, "withdraw", [me, num(1n, "i128")]), open(none, none, 1), join(1, none)]) expect(await still.refusal(f)).toBeNull();
    expect(reads).toEqual([]);
  });
});

describe("without one", () => {
  const only = "Only coins can be picked until today's prices are measured. Nothing was sent.";
  it("only coins, and it says so", async () => {
    const { still } = rule({ days: async () => Promise.reject(new Error("testnet is down")) });
    expect(await still.refresh()).toBe(false);
    expect(still.error).toBe("testnet is down");
    expect(await still.refusal(open(XLM, BTC, 1))).toBeNull();
    expect(await still.refusal(open(XAU, BTC, 1))).toBe(only);
  });
  it("an answer counts for two hours, also while the chain is silent", async () => {
    let up = true;
    const { still, clock } = rule({ days: async () => (up ? days : Promise.reject(new Error("silent"))) });
    await still.refresh();
    up = false;
    clock.s += STILL_FOR;
    expect(await still.refresh()).toBe(false);
    expect(await still.refusal(open(XAU, BTC, 1))).toBeNull();
    clock.s += 1;
    expect(await still.refusal(open(XAU, BTC, 1))).toBe(only);
  });
});
