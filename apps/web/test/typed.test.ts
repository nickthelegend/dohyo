/** A fight typed as a line. What it can't read it must say, and it must never set up something that wasn't written. */
import { expect, it } from "vitest";
import { FIGHT_MARKETS } from "@dohyo/sdk";
import { EXAMPLES, MOST, readCall } from "../src/lib/typed";

const no = (line: string) => {
  const r = readCall(line);
  return "no" in r ? r.no : `understood as ${JSON.stringify(r.call)}`;
};
const call = (line: string) => {
  const r = readCall(line);
  return "call" in r ? r.call : r.no;
};

it("reads both examples it shows", () => {
  expect(EXAMPLES.map(call)).toEqual([{ sym: "BTC", up: true, stake: 2 }, { sym: "ETH", up: false, rounds: 1 }]);
});
it("takes the parts in any order, glued together or in capitals", () => {
  const all = { sym: "BTC", up: true, stake: 2, rounds: 3 };
  for (const s of ["btc up 2 xlm 15 min", "15min 2XLM UP BTC", "  Bitcoin,  up,2 xlm; 15 Minutes. ", "$BTC ▲ 2 15m", "btc-up 2 xlm 15 m", "I bet 2 XLM BTC goes up in 15 minutes!"]) expect(call(s), s).toEqual(all);
});
it("knows every coin the desk offers, by its sign", () => {
  for (const m of FIGHT_MARKETS) expect(call(`${m.symbol} down`), m.symbol).toEqual({ sym: m.symbol, up: false });
});
it("tells the coin XLM from a stake in XLM", () => {
  expect(call("XLM up 2 XLM")).toEqual({ sym: "XLM", up: true, stake: 2 });
  expect(call("xlm 5 down")).toEqual({ sym: "XLM", up: false, stake: 5 });
  expect(call("up 2 lumens")).toEqual({ up: true, stake: 2 });
  expect(call("lumens up")).toEqual({ sym: "XLM", up: true });
});
it("leaves out what wasn't said", () => {
  expect(call("sol")).toEqual({ sym: "SOL" });
  expect(call("down")).toEqual({ up: false });
  expect(call("1 hour")).toEqual({ rounds: 12 });
  expect(call("an hour")).toEqual({ rounds: 12 });
  expect(call("7")).toEqual({ stake: 7 });
});
it("names the word it doesn't know", () => {
  expect(no("doge up")).toBe('What is "doge"?');
  expect(no("btc not up")).toBe('What is "not"?');
  expect(no("btc up 10x")).toBe('What is "x"?');
  expect(no("btc up -2")).toBe('What is "-2"?');
  expect(no("btc up two xlm")).toBe('What is "two"?');
  expect(no("btc up €5")).toBe('What is "€5"?');
  expect(no("antidisestablishmentarianism")).toBe('What is "antidisestabli…"?');
  expect(no("🐸🐸🐸 up")).toBe('What is "🐸🐸🐸"?');
  expect(no("constructor up")).toBe('What is "constructor"?');
  expect(no("<b>btc</b>")).toContain("What is");
});
it("never picks between two", () => {
  expect(no("btc up down")).toBe("Up or down? Pick one.");
  expect(no("btc eth up")).toBe("One coin at a time.");
  expect(no("btc up 2 xlm 5 xlm")).toBe("One stake, please.");
  expect(no("btc up 1,000")).toBe("One stake, please.");
  expect(no("btc up 5 min 10 min")).toBe("One time, please.");
  expect(call("btc btc up up")).toEqual({ sym: "BTC", up: true });
});
it("says which stakes and times there are", () => {
  for (const s of ["btc up 0", "btc up 1.5 xlm", "btc up 11 xlm", "btc up 99999999999999999999 xlm"]) expect(no(s), s).toBe(`Stake 1 to ${MOST} whole XLM.`);
  for (const s of ["btc up 7 min", "btc up 30 s", "btc up 2 hours", "btc up 0 min"]) expect(no(s), s).toBe("Fights run 5, 10, 15, 30 or 60 min.");
  for (const s of ["btc up $5", "btc up 5 usd", "btc up 5 USDC"]) expect(no(s), s).toBe("Stakes are in XLM.");
});
it("refuses what no contract takes", () => {
  expect(no("usdc up")).toBe("No fights on USDC.");
  expect(no("matic down")).toBe("No fights on MATIC.");
  expect(call("btc/usd up")).toEqual({ sym: "BTC", up: true });
});
it("asks when there is nothing in it", () => {
  for (const s of ["", "   ", "?!", "…"]) expect(no(s), s).not.toContain("understood");
  expect(no("")).toBe("");
  expect(no("i bet")).toBe("Which coin? Up or down?");
});
