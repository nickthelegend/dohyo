import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { JOIN_LEAD, type Clash } from "@dohyo/sdk";
import { HOUSE_MAX_STAKE, House, MOST_HELD, pickSide, wants } from "../src/house.ts";

const side = (symbol: string, up: boolean) => ({ market: { feed: 0, symbol }, up });
const bots = new Set(["TALOS", "MILON"]);
const NOW = 1_797_900_000;
const clash = (over: Partial<Clash> = {}): Clash =>
  ({
    id: 1n, creator: "PLAYER", a: side("XLM", true), b: side("XLM", false), b_open: false, stake: 10_000_000n,
    start_ts: BigInt(NOW + JOIN_LEAD + 200), rounds: 1, status: { tag: "Open" }, ...over,
  }) as Clash;

describe("what the house takes", () => {
  it("takes a player's open clash", () => expect(wants(clash(), bots, NOW, false)).toBe(true));
  it("never takes its own, a matched one, or one over its limit", () => {
    expect(wants(clash({ creator: "MILON" }), bots, NOW, false)).toBe(false);
    expect(wants(clash({ status: { tag: "Matched" } }), bots, NOW, false)).toBe(false);
    expect(wants(clash({ stake: HOUSE_MAX_STAKE + 1n }), bots, NOW, false)).toBe(false);
  });
  it("leaves a challenge meant for someone else alone, and answers one meant for it", () => {
    expect(wants(clash({ invited: "FRIEND" }), bots, NOW, false)).toBe(false);
    expect(wants(clash({ invited: "TALOS" }), bots, NOW, false)).toBe(true);
  });
  it("keeps a fight held for a friend until just before it closes", () => {
    expect(wants(clash(), bots, NOW, true)).toBe(false);
    expect(wants(clash({ start_ts: BigInt(NOW + JOIN_LEAD + 35) }), bots, NOW, true)).toBe(true);
  });
  it("never joins in the last four minutes before the bell, not even a fight meant for it", () => {
    for (const left of [JOIN_LEAD + 5, JOIN_LEAD, JOIN_LEAD - 1, 60, 5]) {
      expect(wants(clash({ start_ts: BigInt(NOW + left) }), bots, NOW, false)).toBe(false);
      expect(wants(clash({ start_ts: BigInt(NOW + left), invited: "TALOS" }), bots, NOW, false)).toBe(false);
    }
  });
});

describe("the corner the house picks", () => {
  it("takes the side on offer when the corner is fixed", () => {
    expect(pickSide(clash())).toEqual(side("XLM", false));
  });
  it("never picks the opponent's own side in an open corner", () => {
    const c = clash({ b_open: true, a: side("BTC", true) });
    for (let i = 0; i < 500; i++) {
      const s = pickSide(c);
      expect(s.market.symbol === "BTC" && s.up).toBe(false);
    }
  });
});

describe("coins that hardly move today", () => {
  const open = clash({ b_open: true, a: side("BTC", true) });
  const picks = (moves: (s: string) => boolean) => new Set(Array.from({ length: 300 }, () => pickSide(open, undefined, moves)).map((s) => s.market.symbol));
  it("aren't picked by a bot", () => expect([...picks((s) => s === "ETH" || s === "SOL")].sort()).toEqual(["ETH", "SOL"]));
  it("still leave a waiting player a fight when that is all of them", () => expect(picks(() => false).size).toBe(8));
});

describe("fights that may be meant for a friend", () => {
  const key = () => Keypair.random();
  const house = new House({ RELAYER: key(), KEEPER: key(), TALOS: key(), MILON: key(), ATALANTA: key() });
  const local = key().publicKey();
  const elsewhere = key().publicKey();
  house.meet(local);

  it("takes a fight opened through this server at once", () => {
    expect(house.waits("clash", 1n, local)).toBe(false);
  });
  it("waits on one opened through another server, which alone knows if it is held", () => {
    expect(house.waits("clash", 2n, elsewhere)).toBe(true);
    expect(house.waits("royale", 2n, elsewhere)).toBe(true);
  });
  it("waits on a local one its player kept for a friend", () => {
    house.hold("clash", "3", "1.1.1.1");
    expect(house.waits("clash", 3n, local)).toBe(true);
    expect(house.waits("royale", 3n, local)).toBe(false);
  });
  it("lets one visitor hold it back only so often and so long", () => {
    const h = new House({ RELAYER: key(), KEEPER: key(), TALOS: key(), MILON: key(), ATALANTA: key() });
    h.meet(local);
    const t = Date.now();
    const holds = Array.from({ length: 1_000 }, (_, i) => h.hold("clash", String(i + 1), "6.6.6.6", t - 3_600_000 + i));
    expect(holds.filter(Boolean)).toHaveLength(MOST_HELD);
    expect(h.waits("clash", 500n, local)).toBe(false);
    expect(h.hold("clash", "500", "1.1.1.1", t - 1)).toBe(true); // somebody else still can
    // Asking again doesn't make it last longer.
    expect(h.hold("clash", "1", "6.6.6.6", t - 1)).toBe(true);
    expect([h.waits("clash", 1n, local), h.waits("clash", 500n, local)]).toEqual([false, true]);
  });
});
