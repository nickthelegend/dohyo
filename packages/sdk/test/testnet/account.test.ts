/** What a player on testnet is told, checked against testnet itself. */
import { describe, expect, it } from "vitest";
import { Agon, JOIN_LEAD, RESOLUTION, accountOf, birthOf, openRound } from "../../src/index.js";

/** smart-account-kit's shared deployer on testnet, and Ada's credential id from the Dec 17 demo run. Both are public. */
const DEPLOYER = "GAAH4OT36RRCCAGKARGPN2HLHT2NOBVFHO4GUHA6CF7UKQ4MMV24WQ4N";
const ADA = "4b2b2ba002bb1d4b44bf243b6bb234dee64e3f397cc00d9c48af202a5855f29f";

describe("signing in on a new device", () => {
  it("finds an account from its passkey, though the same passkey is also a key to a squad's vault", async () => {
    expect(accountOf(ADA, DEPLOYER)).toBe("CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6");
    expect(await birthOf(ADA, DEPLOYER)).toMatchObject({ creationLedger: 6299510, creationTransactionHash: "66a659c23d7334f056cea4e453bbaabd233c17d3a0c89f55de67f4ac353325e2" });
  }, 60_000);

  it("says so when a passkey has no account", async () => {
    expect(await birthOf("00".repeat(32), DEPLOYER)).toBeNull();
  }, 60_000);
});

describe("an account that is short of XLM", () => {
  it("is told so, not that the clash is reserved for somebody else", async () => {
    const side = (up: boolean) => ({ market: { feed: 0, symbol: "XLM" }, up });
    const creator = accountOf(ADA, DEPLOYER);
    await expect(new Agon().clash.open({ creator, a: side(true), b: side(false), stake: 10n ** 13n, startTs: openRound(RESOLUTION, undefined, JOIN_LEAD + 30), rounds: 1 })).rejects.toThrow("Not enough XLM for this.");
  }, 60_000);
});
