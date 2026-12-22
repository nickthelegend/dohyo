import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, authorizeEntry, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { TESTNET } from "../../src/network.js";
import {
  canAccept, canonical, checkSignature, cleanName, cleanText, dmChannel, frames, openChallenge, readEntries, sealChallenge, signedBytes, squadLevel, webAuthEntry, writeEntries,
  type ClashCard, type SignInChallenge, type Signed, type SocialEvent,
} from "../../src/social.js";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const account = "CBRMIAGFZVNCCYSUWPXVCVNPQZ64Z5CJBC7FB7GGSMDCS64AJKXRY6M2";
const other = "CBEKQA2IRT6UGTTHQNOM7FIHVWWR7GMPSVN63ZDKB54MGCUGKZISMYVC";
const home = "play.example:5190";

describe("signed actions", () => {
  const seed = ed25519.utils.randomSecretKey();
  const sign = (over: Partial<Signed<"message.send">> = {}): Signed<"message.send"> => {
    const bare = { type: "message.send" as const, body: { channel: "room:1", text: "hi" }, key: hex(ed25519.getPublicKey(seed)), at: 1, nonce: "n", ...over };
    return { ...bare, sig: hex(ed25519.sign(signedBytes(home, account, bare), seed)) };
  };

  it("signs the same bytes whatever the order of the keys", () => {
    expect(canonical({ b: 1, a: { d: undefined, c: [1, "x", null, true] } })).toBe('{"a":{"c":[1,"x",null,true]},"b":1}');
    expect(() => canonical({ a: 1n })).toThrow(/can't be signed/);
    expect(() => canonical(NaN)).toThrow(/finite/);
  });

  it("holds for this site, account and action only", () => {
    const s = sign();
    expect(checkSignature(home, account, s)).toBe(true);
    expect(checkSignature("evil.example", account, s)).toBe(false);
    expect(checkSignature(home, other, s)).toBe(false);
    for (const change of [{ body: { channel: "room:1", text: "ho" } }, { body: { channel: "room:2", text: "hi" } }, { at: 2 }, { nonce: "m" }, { type: "message.delete" }, { key: hex(ed25519.getPublicKey(ed25519.utils.randomSecretKey())) }, { sig: "00" }, { key: "zz" }])
      expect(checkSignature(home, account, { ...s, ...change } as Signed)).toBe(false);
  });
});

describe("the sign-in request", () => {
  const server = Keypair.random();
  const args = {
    account, home_domain: home, web_auth_domain: home, web_auth_domain_account: server.publicKey(), nonce: "n1", chat_key: "ab".repeat(32), chat_key_expires: "99", chat_key_scope: "chat",
  };
  /** Signs an entry with any key, also one that isn't the entry's own. */
  const signedBy = (kp: Keypair, e: xdr.SorobanAuthorizationEntry) =>
    authorizeEntry(e, async (_, payload) => {
      const pair = (k: string, v: Uint8Array) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: xdr.ScVal.scvBytes(v) });
      return { signatureScVal: xdr.ScVal.scvVec([xdr.ScVal.scvMap([pair("public_key", kp.rawPublicKey()), pair("signature", kp.sign(payload as Buffer))])]) };
    }, 100, TESTNET.passphrase);
  const challenge = async (mine = args, theirs = args, signer = server): Promise<SignInChallenge> => ({
    authorization_entries: writeEntries([await signedBy(signer, webAuthEntry(server.publicKey(), theirs, 1n)), webAuthEntry(account, mine, 2n)]),
    network_passphrase: TESTNET.passphrase, web_auth_contract: "", server_account: server.publicKey(), home_domain: home, web_auth_domain: home, chat_key: args.chat_key, chat_key_expires: 99, server_time: 0, expires_ledger: 100,
  });
  const asked = { account, chatKey: args.chat_key, home };

  it("gives back the account's own entry, and seals it beside the server's", async () => {
    const c = await challenge();
    const mine = openChallenge(c, asked);
    expect(readEntries(sealChallenge(c, account, mine)).map((e) => e.toXDR("base64"))).toEqual(readEntries(c.authorization_entries).map((e) => e.toXDR("base64")));
  });

  it("is refused when anything in it isn't what this browser asked for", async () => {
    const both = (o: Partial<typeof args>) => challenge({ ...args, ...o }, { ...args, ...o });
    const wrong: [Promise<SignInChallenge>, RegExp][] = [
      [both({ account: other }), /another account/],
      [both({ home_domain: "evil.example" }), /another site/],
      [both({ chat_key: "cd".repeat(32) }), /another chat key/],
      [both({ chat_key_scope: "everything" }), /scope or expiry/],
      [both({ chat_key_expires: "100" }), /scope or expiry/],
      [challenge(args, { ...args, nonce: "n2" }), /halves differ/],
      [challenge(args, args, Keypair.random()), /server didn't sign/],
      [challenge().then((c) => ({ ...c, network_passphrase: "Public Global Stellar Network ; September 2015" })), /another network/],
    ];
    for (const [c, why] of wrong) {
      const made = await c;
      expect(() => openChallenge(made, asked)).toThrow(why);
    }
  });

  it("is refused when the entry would do more than sign in", async () => {
    const c = await challenge();
    const [theirs, mine] = readEntries(c.authorization_entries);
    const more = new xdr.SorobanAuthorizationEntry({ credentials: mine.credentials, rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: mine.rootInvocation.function, subInvocations: [mine.rootInvocation] }) });
    expect(() => openChallenge({ ...c, authorization_entries: writeEntries([theirs, more]) }, asked)).toThrow(/something else/);
  });
});

describe("text", () => {
  it("drops characters that hide or turn text, and keeps the rest as it was typed", () => {
    expect(cleanText(" a\u202Eb\u0000c\r\nd\n\n\n\ne ")).toBe("a b c\nd\n\ne");
    expect(cleanText("<script>alert(1)</script> 🔥👨‍👩‍👧")).toBe("<script>alert(1)</script> 🔥👨‍👩‍👧");
    expect(cleanText("🔥🔥🔥", 2)).toBe("🔥🔥");
    const once = cleanText("  x\u2028 \n\n\n y ");
    expect(cleanText(once)).toBe(once);
  });
  it("leaves no markup in a name", () => {
    expect(cleanName('<img src=x onerror="a">Nía  O\'Neil_7')).toBe("img srcx onerroraNía O'N");
    expect(cleanName("  \u200b✅ ")).toBe("");
  });
});

it("counts levels from chain facts", () => {
  const f = { balance: "0", fights: 0, wins: 0, losses: 0, draws: 0, warsWon: 0 };
  expect(squadLevel(f)).toEqual({ level: 1, points: 0, next: 20 });
  expect(squadLevel({ ...f, wins: 2 })).toEqual({ level: 2, points: 20, next: 60 });
  expect(squadLevel({ ...f, wins: 1 })).toMatchObject({ level: 1 });
  expect(squadLevel({ ...f, wins: 6 })).toMatchObject({ level: 3, next: 120 });
  expect(squadLevel({ ...f, balance: "99999999999999" }).points).toBe(200);
});

it("lets the right person take a challenge, in time", () => {
  const side = { player: null, name: "", symbol: "BTC", up: true };
  const c: ClashCard = { kind: "clash", id: "1", status: "Open", stake: "1", startTs: 1_000, endTs: 1_300, rounds: 1, a: { ...side, player: account }, b: side, invited: null, winner: null, stale: false };
  expect(canAccept(c, other, 700_000)).toBe(true);
  expect(canAccept(c, account, 700_000)).toBe(false);
  expect(canAccept(c, null, 700_000)).toBe(false);
  // Every corner closes four minutes before its bell.
  expect([241, 240, 239, 0, -1].map((left) => canAccept(c, other, (1_000 - left) * 1_000))).toEqual([true, true, false, false, false]);
  expect(canAccept({ ...c, invited: account }, other, 700_000)).toBe(false);
  expect(canAccept({ ...c, status: "Matched" }, other, 700_000)).toBe(false);
  expect(dmChannel(other, account)).toBe(dmChannel(account, other));
});

it("reads events that arrive in pieces", async () => {
  const bytes = new TextEncoder().encode('retry: 1\n\n: ping\n\nid: 7\ndata: {"type":"reset"}\n\ndata: {"type":"typing","channel":"é","who":"","name":""}\n\n');
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const b of bytes) c.enqueue(new Uint8Array([b]));
      c.close();
    },
  });
  const got: { id?: string; e: SocialEvent }[] = [];
  for await (const f of frames(body)) got.push({ id: f.id, e: JSON.parse(f.data) });
  expect(got).toEqual([{ id: "7", e: { type: "reset" } }, { id: undefined, e: { type: "typing", channel: "é", who: "", name: "" } }]);
});
