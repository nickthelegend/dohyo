import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { JOIN_LEAD, type Clash, type SquadMemberOnChain } from "@dohyo/sdk";
import { HOUSE_FLOOR, HOUSE_MAX_STAKE, House, MOST_HELD, alwaysUntil, mayAsk, pickSide, restsBecause, wants } from "../src/house.ts";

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
  const house = new House({ TALOS: key(), MILON: key(), ATALANTA: key() });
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
    const h = new House({ TALOS: key(), MILON: key(), ATALANTA: key() });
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

describe("house fights around the clock", () => {
  const until = alwaysUntil("2027-01-31")!;
  const at = (iso: string) => Date.parse(iso) / 1000;
  const now = at("2026-12-24T03:00:00Z");
  const full = [{ name: "Kashi", has: HOUSE_FLOOR }, { name: "Iwao", has: 9_000n * 10_000_000n }];
  const rests = (over: Partial<Parameters<typeof restsBecause>[0]> = {}) => restsBecause({ now, until, here: false, fights: [], isBot: (a) => bots.has(a), purses: full, ...over });
  const fight = (over: Partial<Clash>) => clash({ start_ts: BigInt(now + 300), joiner: "TALOS", status: { tag: "Matched" }, ...over });

  it("go on with nobody here until the last second of the setting's day, then only while somebody is here", () => {
    expect(rests()).toBeUndefined();
    expect(rests({ now: at("2027-01-31T23:59:59Z") })).toBeUndefined();
    for (const later of ["2027-02-01T00:00:00Z", "2027-06-01T12:00:00Z"]) {
      expect(rests({ now: at(later) })).toBe("nobody is here");
      expect(rests({ now: at(later), here: true })).toBeUndefined();
    }
  });
  it("without the setting need somebody here", () => {
    expect(alwaysUntil(undefined)).toBeUndefined();
    expect(alwaysUntil("")).toBeUndefined();
    expect(rests({ until: undefined })).toBe("nobody is here");
    expect(rests({ until: undefined, here: true })).toBeUndefined();
  });
  it("a day that isn't one stops the server from starting, instead of meaning never or for ever", () => {
    for (const bad of ["31.01.2027", "2027-13-01", "2027-02-30", "soon"]) expect(() => alwaysUntil(bad)).toThrow("DOHYO_HOUSE_ALWAYS_UNTIL");
  });
  it("stop while somebody waits for a rival, and until that fight is over", () => {
    for (const here of [false, true]) {
      const waiting = fight({ id: 7n, joiner: undefined, status: { tag: "Open" }, start_ts: BigInt(now + JOIN_LEAD + 60) });
      expect(rests({ here, fights: [waiting] })).toBe("fight #7 comes first");
      expect(rests({ here, fights: [fight({ id: 8n })] })).toBe("fight #8 comes first");
      const [start, rounds] = [BigInt(now - 299), 1];
      expect(rests({ here, fights: [fight({ id: 9n, start_ts: start, rounds })] })).toBe("fight #9 comes first");
      expect(rests({ here, fights: [fight({ id: 9n, start_ts: start - 1n, rounds })] })).toBeUndefined();
    }
  });
  it("count a bot's own fight with a person as that person's", () => {
    expect(rests({ fights: [fight({ id: 5n, creator: "MILON", joiner: "PLAYER" })] })).toBe("fight #5 comes first");
  });
  it("don't wait for each other's fights, for one nobody took in time, or for one that is hours away", () => {
    expect(rests({ fights: [fight({ creator: "MILON" }), fight({ creator: "MILON", joiner: undefined, status: { tag: "Open" } })] })).toBeUndefined();
    expect(rests({ fights: [fight({ joiner: undefined, status: { tag: "Open" }, start_ts: BigInt(now + JOIN_LEAD - 1) })] })).toBeUndefined();
    expect(rests({ fights: [fight({ start_ts: BigInt(now + 6 * 3_600) })] })).toBeUndefined();
  });
  it("aren't silenced for a day by a fight that is held for a friend tomorrow, but make room when it's five minutes away", () => {
    const held = (inSeconds: number) => fight({ id: 6n, joiner: undefined, invited: "FRIEND", status: { tag: "Open" }, start_ts: BigInt(now + inSeconds) });
    expect(rests({ fights: [held(20 * 3_600)] })).toBeUndefined();
    expect(rests({ fights: [held(601)] })).toBeUndefined();
    expect(rests({ fights: [held(600)] })).toBe("fight #6 comes first");
    expect(rests({ fights: [held(300)] })).toBe("fight #6 comes first");
  });
  it("stop when one of the two is below the floor, and say which and how much it has", () => {
    const low = (has: bigint | null) => rests({ purses: [full[1], { name: "Kashi", has }] });
    expect(low(HOUSE_FLOOR)).toBeUndefined();
    expect(low(HOUSE_FLOOR - 5_000_000n)).toBe("Kashi can spend 299.50 XLM, and stops below 300");
    expect(low(null)).toBe("Kashi's balance hasn't been read yet");
  });
  it("ask Friendbot once a day at most, and whenever somebody is here", () => {
    const day = 86_400_000;
    expect([mayAsk(false, undefined, day), mayAsk(false, 0, day - 1), mayAsk(false, 0, day), mayAsk(true, day - 1, day)]).toEqual([true, false, true, true]);
  });
  it("are told in /health: until when, and why they rest", () => {
    const keys = { RELAYER: Keypair.random(), KEEPER: Keypair.random(), TALOS: Keypair.random(), MILON: Keypair.random(), ATALANTA: Keypair.random() };
    expect(new House(keys).always).toBeNull();
    expect(new House(keys, Date.now() - 1).always).toMatchObject({ on: false });
    expect(new House(keys, 4_000_000_000_000).always).toEqual({ until: "2096-10-02T07:06:40.000Z", on: true, rests: null });
  });
});

describe("one house seat per squad", () => {
  // Unit tests of the decision and lock. No transactions are sent.
  function forming() {
    const h = new House({ TALOS: Keypair.random(), MILON: Keypair.random(), ATALANTA: Keypair.random() });
    const [rival, kashi, sugi] = h.bots;
    const members: SquadMemberOnChain[] = [{ address: "C-founder", name: "Founder", key: new Uint8Array(97) }];
    const get = vi.spyOn(rival.agon.squads, "get").mockResolvedValue({ id: 2n, members, name: "Test", founder: members[0].address, invite: new Uint8Array(32), created_at: 0n });
    const passes = { [kashi.address]: "ab".repeat(64), [sugi.address]: "cd".repeat(64) };
    const join = vi.spyOn(kashi, "send").mockResolvedValue({ hash: "unit", result: undefined });
    const other = vi.spyOn(sugi, "send").mockRejectedValue(new Error("Unexpected second join."));
    return { h, members, get, passes, join, other, sugi, kashi, rival };
  }

  it("uses one of two passes and refuses a second bot already on the roster", async () => {
    const { h, members, passes, join, other, sugi } = forming();
    await expect(h.fillSquad(2n, passes)).resolves.toEqual(["unit"]);
    members.push({ address: sugi.address, name: "Not a bot", key: sugi.kp.rawPublicKey() });
    await expect(h.fillSquad(2n, passes)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    expect(join).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });

  it("locks before reading, stays locked through confirmation and releases after failure", async () => {
    const { h, get, passes, join, other, sugi } = forming();
    let fail!: (e: Error) => void;
    join.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const first = h.fillSquad(2n, passes);
    await expect(h.fillSquad(2n, { [sugi.address]: passes[sugi.address] })).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    await vi.waitFor(() => expect(join).toHaveBeenCalledTimes(1));
    await expect(h.fillSquad(2n, passes)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    expect(get).toHaveBeenCalledTimes(1);
    fail(new Error("Join failed."));
    await expect(first).rejects.toThrow("Join failed.");
    await expect(h.fillSquad(2n, passes)).resolves.toHaveLength(1);
    expect(other).not.toHaveBeenCalled();
  });

  it("recognizes a bot key under a different address and checks other servers' registered bots", async () => {
    const { h, members, passes, join, sugi, rival } = forming();
    members[0].key = sugi.kp.rawPublicKey();
    await expect(h.fillSquad(2n, passes)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    const other = Keypair.random();
    members[0] = { address: other.publicKey(), key: other.rawPublicKey(), name: "Player" };
    vi.spyOn(rival.agon.season, "houseNames").mockResolvedValueOnce(["Bot"]).mockRejectedValueOnce(new Error("Register unavailable."));
    await expect(h.fillSquad(2n, passes)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    await expect(h.fillSquad(2n, passes)).rejects.toThrow("Register unavailable.");
    expect(join).not.toHaveBeenCalled();
  });
});
