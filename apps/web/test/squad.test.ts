import { ed25519 } from "@noble/curves/ed25519.js";
import { inviteMessage } from "@dohyo/sdk";
import { afterEach, expect, it, vi } from "vitest";
import published from "../../../deployments/server-accounts.json";
import { api } from "../src/lib/server";
import { canFightAs, fillWithHouse, houseSeats, type Squad } from "../src/lib/squad";

vi.mock("../src/lib/wake", () => ({ onReturn: () => () => {} }));
vi.mock("../src/lib/names", () => ({ nameFor: vi.fn() }));

const bots = [published.talos, published.milon, published.atalanta].map((address) => ({ address }));
const seed = ed25519.utils.randomSecretKey();
const invite = Buffer.from(seed).toString("base64url");
const squad = (...addresses: string[]): Squad => ({
  id: "2", name: "Test", founder: addresses[0], createdAt: 0, vault: addresses.length === 3 ? "C-vault" : "",
  members: addresses.map((address) => ({ address, name: "Player", publicKey: "", credentialId: "" })),
});
afterEach(() => { vi.restoreAllMocks(); });

it("issues one address-bound invite and keeps the last seat for a friend", async () => {
  const send = vi.spyOn(api, "fillSquad").mockResolvedValue({ hashes: [] });
  await fillWithHouse(squad("C-founder"), invite, bots);
  const [[id, passes]] = send.mock.calls;
  expect(Object.keys(passes)).toEqual([published.milon]);
  expect(ed25519.verify(Buffer.from(passes[published.milon], "hex"), inviteMessage(id, published.milon), ed25519.getPublicKey(seed))).toBe(true);
  await expect(fillWithHouse(squad("C-founder", published.atalanta), invite, bots)).rejects.toThrow("Invite a friend");
  await expect(fillWithHouse({ ...squad("C-founder"), registerUnavailable: true }, invite, bots)).rejects.toThrow("Invite a friend");
  expect(send).toHaveBeenCalledTimes(1);
});

it("keeps fights off an old vault, even when a bot key has a different seat address", () => {
  const s = squad("C-founder", "C-friend", published.milon);
  expect(canFightAs(s)).toBe(true);
  s.members[1].keyAddress = published.atalanta;
  expect(houseSeats(s)).toBe(2);
  expect(canFightAs(s)).toBe(false);
  expect(canFightAs(squad("C-founder", published.milon, published.atalanta))).toBe(false);
  expect(canFightAs(squad("C-founder", published.milon))).toBe(false);
});
