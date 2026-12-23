import { expect, it } from "vitest";
import type { Clash } from "@dohyo/sdk";
import { asClash, joined } from "../src/lib/past";
import { noteHouse } from "../src/lib/demo";

const fight = (id: number, creator: string, joiner: string | null, tag = "Settled") => ({ id: BigInt(id), creator, joiner, status: { tag } }) as Clash;
const ids = (list: Clash[]) => list.map((c) => Number(c.id));
noteHouse("GIWAO", "Iwao");
noteHouse("GKASHI", "Kashi");

it("the contracts' own word goes before our server's copy, and nothing is there twice", () => {
  const both = joined([fight(9, "CANN", "GIWAO", "Settled")], [fight(9, "CANN", "GIWAO", "Matched"), fight(4, "CANN", "CBEN")]);
  expect(ids(both)).toEqual([9, 4]);
  expect(both[0].status.tag).toBe("Settled");
});
it("a copy reads like the fight itself, prices and the time of the verdict included", () => {
  const side = { symbol: "BTC", up: true, start: "10000", end: "10100", score: "100" };
  const c = asClash({ id: "7", creator: "CANN", joiner: "GIWAO", invited: null, a: side, b: { ...side, symbol: "XLM", up: false }, bOpen: false, stake: "20000000", startTs: 1_000, rounds: 1, status: "Settled", winner: "CANN", stale: false, settledAt: 1_320 });
  expect(c).toMatchObject({ id: 7n, stake: 20_000_000n, a_start: 10_000n, a_end: 10_100n, winner: "CANN", settled_at: 1_320n, status: { tag: "Settled" } });
  expect(c.a.market.symbol + c.b.market.symbol).toBe("BTCXLM");
});
it("one account's fights are only its own, a bot's too", () => {
  const list = [fight(12, "GKASHI", "GIWAO"), fight(11, "CBEN", "GIWAO"), fight(10, "CANN", null, "Open")];
  expect(ids(joined(list, [fight(3, "CANN", "CBEN")], "CANN"))).toEqual([10, 3]);
  expect(ids(joined(list, [], "GIWAO"))).toEqual([12, 11]);
});
it("fights of bots among themselves aren't on everybody's list", () => {
  expect(ids(joined([fight(12, "GKASHI", "GIWAO"), fight(11, "CBEN", "GIWAO"), fight(10, "GIWAO", null, "Open")], []))).toEqual([11]);
});
