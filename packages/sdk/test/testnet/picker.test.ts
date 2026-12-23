/** Asks the live contracts about every coin the app offers, by simulation: nothing is signed or sent. */
import { describe, expect, it } from "vitest";
import { Agon, FIGHT_MARKETS, JOIN_LEAD, TESTNET, nextBoundary, xlmToStroops } from "../../src/index.js";

describe("the coin picker", () => {
  it("offers only coins that Clash, Royale and Rooms accept", async () => {
    const agon = new Agon(), creator = TESTNET.readAccount, stake = xlmToStroops("1");
    const bell = () => nextBoundary(JOIN_LEAD + 30);
    const asked = ({ feed, symbol }: (typeof FIGHT_MARKETS)[number]) => ({ feed, symbol });
    const [xlm, btc] = ["XLM", "BTC"].map((s) => asked(FIGHT_MARKETS.find((m) => m.symbol === s)!));
    const refused: string[] = [];
    for (const m of FIGHT_MARKETS.map(asked)) {
      const games = {
        clash: () => agon.clash.open({ creator, a: { market: m, up: true }, stake, startTs: bell(), rounds: 1 }),
        royale: () => agon.royale.create({ creator, stake, startTs: bell(), maxPlayers: 2, pool: [m, m.symbol === "XLM" ? btc : xlm] }),
        room: () => agon.rooms.createRoom(creator, "check", m, 300),
      };
      for (const [game, ask] of Object.entries(games)) await ask().catch((e: Error) => refused.push(`${m.symbol} ${game}: ${e.message}`));
    }
    expect(refused).toEqual([]);
  }, 300_000);
});
