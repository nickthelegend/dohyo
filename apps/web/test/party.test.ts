import { describe, expect, it } from "vitest";
import type { Party, PartyRound } from "@dohyo/sdk";
import { later } from "../src/lib/party";

const seat = (address: string, ready = true) => ({ address, name: address, ready, here: true, points: 0 });
const round = (n: number, locked: string[], more: Partial<PartyRound> = {}): PartyRound => ({ n, symbol: "XLM", state: "pick", opensAt: 0, locksAt: 12_000, endsAt: 27_000, from: "0.1", band: "0.001", locked, lines: [], ...more });
const game = (rounds: PartyRound[], more: Partial<Party> = {}): Party => ({ id: "1", squad: "31", channel: "squad:31:general", host: "kai", state: "on", players: ["kai", "noa", "ren"].map((a) => seat(a)), startsAt: 0, closesAt: 300_000, rounds, of: 5, ...more });

describe("a table's news, in whatever order it comes", () => {
  it("an answer older than the stream takes nobody's line away again, and still brings your own", () => {
    const stream = game([round(1, ["kai", "ren", "noa"])]);
    const answer = game([round(1, ["kai", "ren"], { mine: "0.1002" })]);
    const shown = later(stream, answer).rounds[0];
    expect(shown.locked).toEqual(["kai", "ren", "noa"]);
    expect(shown.mine).toBe("0.1002");
  });
  it("your own line stays while the stream tells of the others, and goes with the round", () => {
    const mine = game([round(1, ["ren"], { mine: "0.1002" })]);
    expect(later(mine, game([round(1, ["ren", "noa"])])).rounds[0].mine).toBe("0.1002");
    expect(later(mine, game([round(1, ["ren"], { state: "done" }), round(2, [])])).rounds[1].mine).toBeUndefined();
  });
  it("a second line of yours takes the place of the first", () => {
    const first = game([round(1, ["ren"], { mine: "0.1002" })]);
    expect(later(first, game([round(1, ["ren"], { mine: "0.0999" })])).rounds[0].mine).toBe("0.0999");
  });
  it("a round that has locked doesn't open again", () => {
    const running = game([round(1, ["kai", "ren"], { state: "run", lines: [{ who: "kai", price: "0.1" }] })]);
    expect(later(running, game([round(1, ["kai", "ren"], { mine: "0.1" })])).rounds[0].state).toBe("run");
  });
  it("in the lobby the last move counts, also when it empties a seat", () => {
    const lobby = (closesAt: number, ...names: string[]) => game([], { state: "lobby", startsAt: null, closesAt, players: names.map((a) => seat(a, false)) });
    expect(later(lobby(200, "kai", "noa", "ren"), lobby(100, "kai", "noa")).players).toHaveLength(3);
    expect(later(lobby(200, "kai", "noa", "ren"), lobby(200, "kai", "noa")).players).toHaveLength(2);
    expect(later(lobby(200, "kai"), game([])).state).toBe("on");
  });
  it("points and who has gone come with the newer of two alike", () => {
    const was = game([round(1, ["kai"])]);
    const now = game([round(1, ["kai"])], { players: [seat("kai"), { ...seat("noa"), here: false }] });
    expect(later(was, now).players[1].here).toBe(false);
  });
});
