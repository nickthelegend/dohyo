import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import { TESTNET, accountDigest, accountSignatures, inviteMessage, signedDigest } from "@dohyo/sdk";
import { afterEach, expect, it, vi } from "vitest";
import published from "../../../deployments/server-accounts.json";
import { api } from "../src/lib/server";
import { ScriptPasskey } from "../../server/test/testnet/script-account";
import { unsigned } from "../../server/src/squads";
import fixture from "../../../packages/sdk/test/fixtures/squad-open-clash-auth.json";
import { social } from "../src/lib/social-client";
import { prepareSecond, storedSecond } from "../src/lib/second-key";
import { timely, voteWords, canFightAs, canPlayAlone, cosignSecond, fillWithHouse, houseSeats, needsSecond, type Proposal, type Squad } from "../src/lib/squad";

vi.mock("../src/lib/wake", () => ({ onReturn: () => () => {} }));
vi.mock("../src/lib/names", () => ({ nameFor: vi.fn() }));

const bots = [published.talos, published.milon, published.atalanta].map((address) => ({ address }));
const seed = ed25519.utils.randomSecretKey();
const invite = Buffer.from(seed).toString("base64url");
const squad = (...addresses: string[]): Squad => ({
  id: "2", name: "Test", founder: addresses[0], createdAt: 0, vault: addresses.length === 3 ? "C-vault" : "",
  members: addresses.map((address) => ({ address, name: "Player", publicKey: "", credentialId: "" })),
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("issues one address-bound invite and keeps the last seat for a member key", async () => {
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

function browser() {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, value: string) => values.set(k, value),
  });
  return values;
}

it("offers Play alone to the passkey founder waiting with a single bot", () => {
  const waiting = squad("C-founder", published.milon);
  expect(canPlayAlone(waiting, waiting.founder)).toBe(false);
  waiting.members[0].credentialId = "credential";
  expect(canPlayAlone(waiting, waiting.founder)).toBe(true);
  expect(canPlayAlone(waiting, "C-friend")).toBe(false);
  expect(canPlayAlone({ ...waiting, registerUnavailable: true }, waiting.founder)).toBe(false);
  waiting.members[1].address = "C-friend";
  expect(canPlayAlone(waiting, waiting.founder)).toBe(false);
});

it("makes one fresh key per squad and reads it back after reload without reusing Quick", async () => {
  const values = browser();
  const guest = Keypair.random();
  vi.stubGlobal("sessionStorage", { getItem: () => guest.secret() });
  const [a, retry, b] = await Promise.all([prepareSecond("2"), prepareSecond("2"), prepareSecond("3")]);
  expect(new Set([a, b, guest].map((k) => k.publicKey())).size).toBe(3);
  expect(retry.publicKey()).toBe(a.publicKey());
  expect(values.size).toBe(2);
  vi.resetModules();
  const reload = await import("../src/lib/second-key");
  expect(reload.storedSecond("2", a.publicKey())?.publicKey()).toBe(a.publicKey());
  expect(reload.storedSecond("2", b.publicKey())).toBeNull();
});

it("reports a missing or damaged key without replacing it", async () => {
  const values = browser();
  const key = await prepareSecond("2");
  const [name] = values.keys();
  values.clear();
  expect(storedSecond("2", key.publicKey())).toBeNull();
  expect(values.size).toBe(0);
  values.set(name, "damaged");
  expect(storedSecond("2", key.publicKey())).toBeNull();
  await expect(prepareSecond("2")).rejects.toThrow("Check browser storage");
  expect(values.get(name)).toBe("damaged");
});

it("stops before funding if browser storage refuses the key", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("storage denied"); } });
  await expect(prepareSecond("2")).rejects.toThrow("Check browser storage");
});

it("adds a second signature to the passkey's exact vote on request and sends just the signed entry", async () => {
  const values = browser();
  const key = await prepareSecond("2");
  const passkey = new ScriptPasskey();
  const s = squad("C-founder", published.milon, key.publicKey());
  s.vault = fixture.vault;
  s.secondKey = key.publicKey();
  s.members[0].credentialId = passkey.credential.toString("base64url");
  s.members[0].publicKey = Buffer.from(passkey.publicKey).toString("hex");
  const expiration = 500;
  const { contextRuleIds } = fixture;
  const auth = await signAuthEntryWithSigners(unsigned(xdr.SorobanAuthorizationEntry.fromXDR(fixture.auth, "base64")), [passkey.at("http://localhost:5190")], {
    networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], expiration, contextRuleIds,
  });
  const pr = { auth, id: "vote", squad: s.id, expiration, contextRuleIds, status: "collecting", signers: [s.founder] } as Proposal;
  const post = vi.spyOn(social, "game").mockResolvedValue({ status: "submitted" });
  expect(needsSecond(s, pr, s.founder)).toBe(true);
  expect(needsSecond(s, { ...pr, status: "submitted" }, s.founder)).toBe(false);
  await expect(cosignSecond(s, { ...pr, signers: [] }, s.founder)).rejects.toThrow("passkey first");
  await expect(cosignSecond(s, { ...pr, expiration: 501 }, s.founder)).rejects.toThrow("doesn't match");
  expect(post).not.toHaveBeenCalled();
  const read = vi.spyOn(api, "get").mockResolvedValue(pr);
  read.mockResolvedValueOnce({ ...pr, deadline: 1 });
  await expect(cosignSecond(s, pr, s.founder)).rejects.toThrow("Vote closed");
  read.mockResolvedValueOnce({ ...pr, auth: fixture.auth });
  await expect(cosignSecond(s, pr, s.founder)).rejects.toThrow("vote changed");
  expect(post).not.toHaveBeenCalled();
  await cosignSecond(s, pr, s.founder);
  expect(read).toHaveBeenCalledWith("/squads/2/proposals/vote");
  const [method, path, body] = post.mock.calls[0];
  expect([method, path, Object.keys(body as object)]).toEqual(["POST", "/squads/2/proposals/vote", ["auth"]]);
  const entry = xdr.SorobanAuthorizationEntry.fromXDR((body as { auth: string }).auth, "base64");
  const c = entry.credentials;
  if (c.type !== "sorobanCredentialsAddress" && c.type !== "sorobanCredentialsAddressV2") throw new Error("Expected a vault signature.");
  const signatures = accountSignatures(c.type === "sorobanCredentialsAddress" ? c.address.signature : c.addressV2.signature);
  const digest = accountDigest(entry, expiration, contextRuleIds);
  expect([...signatures].map(([k, sig]) => signedDigest(xdr.ScVal.fromXDR(k, "base64"), digest, sig)).sort()).toEqual(["", "localhost:5190"]);
  values.clear();
  await expect(cosignSecond(s, pr, s.founder)).rejects.toThrow("on another device");
  expect(post).toHaveBeenCalledTimes(1);
});

it("expires a fight on screen at the cutoff and shows the bell in local time", () => {
  const vote = { status: "collecting", deadline: 3600, summary: "Open a fight, bell at 01:04 UTC" } as Proposal;
  expect(timely(vote, 3599)).toBe(vote);
  expect(timely(vote, 3600)).toMatchObject({ status: "failed", error: "Vote expired" });
  expect(timely({ ...vote, status: "submitted" }, 3600).status).toBe("submitted");
  const local = new Date(3840000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  expect(voteWords(vote)).toBe(`Open a fight, bell at ${local}`);
});
