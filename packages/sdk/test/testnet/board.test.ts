/** The day of prices the charts draw, read from Reflector's storage, against the same prices asked for one by one. */
import { describe, expect, it } from "vitest";
import { Oracle, RESOLUTION } from "../../src/index.js";

describe("Reflector's board", () => {
  const oracle = new Oracle();
  for (const [feed, symbols] of [[0, ["BTC", "XLM", "UNI"]], [1, ["EUR", "THB", "XAU"]]] as const)
    it(`feed ${feed} holds what the contract answers`, async () => {
      const last = await oracle.lastTimestamp(feed);
      const times = Array.from({ length: 280 }, (_, i) => last - i * RESOLUTION);
      const board = await oracle.board(feed, times);
      for (const symbol of symbols) {
        const day = board.get(symbol)!;
        expect(day.length).toBeGreaterThan(200);
        expect(day.map((p) => Number(p.timestamp))).toEqual(day.map((p) => Number(p.timestamp)).sort((a, b) => a - b));
        // The contract itself stops answering a little before a day; its storage keeps the rest until it expires.
        for (const p of [-1, -120, -200].map((i) => day.at(i)!)) expect(await oracle.at({ feed, symbol }, p.timestamp)).toEqual(p);
      }
    }, 60_000);
});
