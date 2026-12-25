/** A friend who gets a link has four whole minutes, whenever it is sent, and the clock they see ends when a house bot may come. */
import { describe, expect, it } from "vitest";
import { FRIEND_LEAD, HOLD_UNTIL, JOIN_LEAD, RESOLUTION, closesAt, nextBoundary, personUntil, type Clash } from "@dohyo/sdk";
import { LEAD, LINK_FOR, botComes, botsSit, insteadOf, leadFor, missed, oneAddress } from "../src/lib/corner";
import { noteHouse, scriptedKind } from "../src/lib/demo";
import scriptAccounts from "../../../deployments/script-accounts.json";
import { wants } from "../../server/src/house";

const GRID = 1_800_000_000; // a bell
const seconds = Array.from({ length: RESOLUTION }, (_, i) => GRID + i);
const BOT = "HOUSE-IWAO";
noteHouse(BOT, "Iwao");
const up = { market: { feed: "Other" as never, symbol: "BTC" }, up: true };
const clash = (over: Partial<Clash> = {}) => ({ id: 1n, creator: "HARU", joiner: undefined, invited: undefined, a: up, b: { ...up, up: false }, b_open: false, stake: 20_000_000n, start_ts: BigInt(GRID), rounds: 1, status: { tag: "Open" }, ...over }) as unknown as Clash;
const house = { ready: true, maxStake: "500000000", bots: [{ name: "Iwao", address: BOT, balance: null }] };

describe("a fight for a friend, opened at any second of the five minutes", () => {
  it("has its first bell at least 8:40 away and leaves the friend four whole minutes before a bot may come", () => {
    for (const t of seconds) {
      const bell = nextBoundary(leadFor(), t), linkIsOut = t + 30;
      expect(bell - t).toBeGreaterThanOrEqual(520);
      expect(bell - t).toBeLessThan(FRIEND_LEAD + RESOLUTION);
      expect(personUntil(bell, true) - linkIsOut).toBeGreaterThanOrEqual(240);
    }
  });
  it("is left alone by the bots until the page's clock is at zero, and taken from then on", () => {
    for (const t of seconds) {
      const bell = nextBoundary(leadFor(), t), c = clash({ start_ts: BigInt(bell) }), zero = personUntil(bell, botComes(house, c.stake, c.invited));
      for (let now = t; now < zero; now++) if (wants(c, new Set([BOT]), now, true)) throw new Error(`a bot comes ${zero - now} s before the clock ends`);
      expect(wants(c, new Set([BOT]), zero, true)).toBe(true);
      expect(closesAt(bell) - zero).toBe(HOLD_UNTIL);
    }
  });
  it("is as fast as before against a house bot", () => {
    expect(leadFor(BOT)).toBe(LEAD);
    expect(LEAD).toBe(JOIN_LEAD + 30);
    for (const t of seconds) expect(nextBoundary(leadFor(BOT), t) - t).toBeLessThan(LEAD + RESOLUTION);
  });
});

describe("the clock over an open corner", () => {
  it("ends when joining closes where no bot may come", () => {
    expect(botComes(house, 20_000_000n, "EMI")).toBe(false);
    expect(botComes(house, 500_000_001n)).toBe(false);
    expect(botComes({ ready: false }, 1n)).toBe(false);
    expect(personUntil(GRID, false)).toBe(closesAt(GRID));
  });
  it("counts on the bots until the server has answered", () => expect(botComes(undefined, 1n)).toBe(true));
  it("of a royale ends when joining closes once every bot sits or no seat is free", () => {
    const at = (entries: string[], max_players = 6) => botsSit(house, { stake: 1n, max_players, entries: entries.map((player) => ({ player })) } as never);
    expect(at(["HARU"])).toBe(true);
    expect(at(["HARU", BOT])).toBe(false);
    expect(at(["HARU", "EMI"], 2)).toBe(false);
  });
});

describe("a friend who comes too late", () => {
  const taken = clash({ joiner: BOT, status: { tag: "Matched" } as never });
  it("reads why, in one line", () => {
    expect(missed(taken, "waiting", GRID, "EMI")).toBe("A bot took this corner.");
    expect(missed(taken, "won", GRID)).toBe("A bot took this corner.");
    expect(missed(clash(), "expired", GRID, "EMI")).toBe("Nobody joined in time.");
    expect(missed(clash(), "cancelled", GRID - 1, "EMI")).toBe("They called it off.");
    expect(missed(clash(), "cancelled", GRID, "EMI")).toBe("Nobody joined in time.");
  });
  it("isn't told so when nothing was missed", () => {
    expect(missed(taken, "waiting", GRID, "HARU")).toBeUndefined(); // the challenger
    expect(missed(clash({ joiner: BOT, invited: BOT }), "live", GRID, "EMI")).toBeUndefined(); // Haru picked the bot
    expect(missed(clash({ joiner: "JIN" }), "live", GRID, "EMI")).toBeUndefined(); // another person was faster
    expect(missed(clash({ creator: BOT, joiner: BOT }), "live", GRID, "EMI")).toBeUndefined(); // the bots among themselves
    expect(missed(clash(), "open", GRID, "EMI")).toBeUndefined();
  });
  it("is somebody else an hour after the bell: the line and its button are gone", () => {
    expect(LINK_FOR).toBe(3_600);
    for (const [c, ph, line] of [[taken, "won", "A bot took this corner."], [clash(), "expired", "Nobody joined in time."], [clash(), "cancelled", "Nobody joined in time."]] as const) {
      expect(missed(c, ph, GRID + 3_600, "EMI")).toBe(line);
      expect(missed(c, ph, GRID + 3_601, "EMI")).toBeUndefined();
      expect(missed(c, ph, GRID + 86_400, "EMI")).toBeUndefined(); // a stranger's fight of yesterday, opened from the list
      expect(missed(c, ph, GRID + 86_400)).toBeUndefined();
    }
  });
  it("is never sent to one of our own script accounts, where nobody sits", () => {
    const ours = Object.keys(scriptAccounts)[0]!;
    expect(scriptedKind(ours)).not.toBeNull();
    for (const ph of ["waiting", "live", "won"]) expect(missed({ ...taken, creator: ours }, ph, GRID, "EMI")).toBeUndefined();
    for (const [ph, now] of [["expired", GRID], ["cancelled", GRID - 1], ["cancelled", GRID]] as const) expect(missed(clash({ creator: ours }), ph, now, "EMI")).toBeUndefined();
  });
  it("gets their own corner back, against whoever sent the link", () => {
    expect(insteadOf(clash())).toEqual({ mine: { ...up, up: false }, theirs: up, rival: "HARU" });
    // The coin was theirs to choose and nobody came: the other side of the challenger's coin.
    expect(insteadOf(clash({ b_open: true }))).toEqual({ mine: { ...up, up: false }, theirs: up, rival: "HARU" });
    const eth = { market: { feed: "Other" as never, symbol: "ETH" }, up: true };
    expect(insteadOf(clash({ b: eth, joiner: BOT }))).toEqual({ mine: eth, theirs: up, rival: "HARU" });
  });
});

describe("a fight for one address", () => {
  const ME = "CCBKKDBHWRNSMCLPC7EWAJOWQY3QN5NXTHRAHSJTPHDMTYUBCYVLVG27", EMI = "CC7AQJBXAV4E6CDXHADXNO5A4NNDQ2YFH6756YNAVLVKOP34JOXGO4W2", G = "GDCONX5CQ5OD6TSOO426EJC425BEKFKUGAQJKDHFWEYLI5J2PNGHY3OC";
  it("can't be sent without one, because it would be open to everybody", () => {
    for (const typed of ["", "   ", "\n\t", "Emi", "C", EMI.slice(0, -1), `${EMI}A`, EMI.replace(/.$/, "A"), EMI.toLowerCase(), `${EMI} ${G}`]) expect(oneAddress(typed, ME), JSON.stringify(typed)).toBeUndefined();
  });
  it("isn't for oneself", () => {
    expect(oneAddress(ME, ME)).toBeUndefined();
    expect(oneAddress(` ${ME} `, ME)).toBeUndefined();
  });
  it("takes a passkey account, a vault or a classic account, with spaces around it", () => {
    expect(oneAddress(EMI, ME)).toBe(EMI);
    expect(oneAddress(` ${EMI}\n`, ME)).toBe(EMI);
    expect(oneAddress(G, ME)).toBe(G);
    expect(oneAddress(ME)).toBe(ME); // nobody is signed in yet; the desk asks again when somebody is
  });
});
