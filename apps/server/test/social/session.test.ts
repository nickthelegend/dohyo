/** Tokens, signatures and replays. No chain here: the passkey approval itself is tested in test/testnet. */
import { randomBytes } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, expect, test } from "vitest";
import { signedBytes, type Signed } from "@dohyo/sdk";
import { Db } from "../../src/social/db.ts";
import { CLOCK_SLACK, KEY_LIFE, SignIn, TOKEN_LIFE, allowedHomes, type Viewer } from "../../src/social/sign-in.ts";

const HOME = "localhost:5190";
const ADA = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6";
const BO = "CBR2K65I4YU2QW2TAOKPHAXNCEEHVWJTP4XTARSLUE4RUGMN6XXYSKTT";
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

let db: Db;
let s: SignIn;
beforeEach(() => {
  db = new Db(":memory:");
  s = new SignIn(db, { web: Keypair.random(), token: randomBytes(32) }, allowedHomes("https://play.example"));
});

/** A chat key the server already knows, as after a sign-in. */
function known(address: string, now = Date.now()) {
  const seed = ed25519.utils.randomSecretKey();
  const v: Viewer = { address, key: hex(ed25519.getPublicKey(seed)), home: HOME };
  db.run("INSERT INTO keys (key, account, home, made_at, expires_at, approval) VALUES (?, ?, ?, ?, ?, '')", v.key, address, HOME, now, now + KEY_LIFE);
  const sign = (over: Partial<Signed> = {}, as = v): Signed => {
    const bare = { type: "message.send" as const, body: { channel: "room:1", text: "hi" }, key: v.key, at: now, nonce: hex(randomBytes(16)), ...over } as Omit<Signed, "sig">;
    return { ...bare, sig: hex(ed25519.sign(signedBytes(as.home, as.address, bare), seed)) } as Signed;
  };
  return { v, sign };
}

test("a token is good for an hour, only as it was given, and only while its chat key is", () => {
  const { v } = known(ADA);
  const now = Date.now();
  const { token, tokenExpiresAt } = s.token(v, now);
  expect(tokenExpiresAt - now).toBeLessThanOrEqual(TOKEN_LIFE);
  expect(s.read(token, now)).toEqual(v);
  expect(() => s.read(token, now + TOKEN_LIFE + 1)).toThrow(expect.objectContaining({ code: "TOKEN_EXPIRED", status: 401 }));
  expect(() => s.read(token, now + KEY_LIFE + 1)).toThrow(expect.objectContaining({ code: "KEY_EXPIRED" }));

  const [h, p, sig] = token.split(".");
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  const forged = Buffer.from(JSON.stringify({ ...claims, sub: BO })).toString("base64url");
  const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  for (const bad of [`${h}.${forged}.${sig}`, `${none}.${p}.`, `${none}.${p}.${sig}`, `${h}.${p}`, `${token}.x`, "", "a.b.c"]) expect(() => s.read(bad, now)).toThrow(expect.objectContaining({ code: "SIGN_IN" }));

  s.end(ADA, v.key);
  expect(() => s.read(token, now)).toThrow(expect.objectContaining({ code: "KEY_EXPIRED" }));
});

test("nobody can sign as somebody else", () => {
  const ada = known(ADA);
  const bo = known(BO);
  const mine = ada.sign();
  expect(() => s.check(ada.v, mine)).not.toThrow();
  const bad = expect.objectContaining({ code: "BAD_SIGNATURE" });
  expect(() => s.check(bo.v, mine)).toThrow(bad); // Bo's session, Ada's signature
  expect(() => s.check(ada.v, bo.sign())).toThrow(bad); // the other way round
  expect(() => s.check(ada.v, bo.sign({ key: ada.v.key }))).toThrow(bad); // Bo's signature under Ada's key
  expect(() => s.check(ada.v, bo.sign({}, ada.v))).toThrow(bad);
  expect(() => s.check(ada.v, { ...mine, body: { channel: "room:1", text: "changed" } } as Signed)).toThrow(bad);
  expect(() => s.check(ada.v, ada.sign({}, { ...ada.v, home: "evil.example" }))).toThrow(bad); // signed for another site
});

test("an action counts once, also after a restart, and not when it is old", () => {
  const { v, sign } = known(ADA);
  const once = sign();
  s.check(v, once);
  s.spend(v, once);
  s.remember(v, once, { id: 7 });
  const again = new SignIn(db, { web: Keypair.random(), token: randomBytes(32) });
  expect(() => again.check(v, once)).toThrow(expect.objectContaining({ code: "REPLAYED", status: 409, more: { result: { id: 7 } } }));
  // Its nonce is forgotten only after its time alone would refuse it.
  const later = Date.now() + 3 * CLOCK_SLACK + 1;
  s.tidy(later);
  expect(() => s.check(v, once, later)).toThrow(expect.objectContaining({ code: "CLOCK" }));
  for (const at of [Date.now() - CLOCK_SLACK - 5_000, Date.now() + CLOCK_SLACK + 5_000]) expect(() => s.check(v, sign({ at }))).toThrow(expect.objectContaining({ code: "CLOCK" }));
});

test("a chat key renews its own token, and only its own", () => {
  const ada = known(ADA);
  const bo = known(BO);
  const r = ada.sign({ type: "session.renew", body: {} }) as Signed<"session.renew">;
  expect(s.read(s.renew(r).token)).toEqual(ada.v);
  expect(() => s.renew(r)).toThrow(expect.objectContaining({ code: "REPLAYED" }));
  expect(() => s.renew({ ...bo.sign({ type: "session.renew", body: {} }), key: ada.v.key } as Signed<"session.renew">)).toThrow(expect.objectContaining({ code: "BAD_SIGNATURE" }));
  s.end(BO, null);
  expect(() => s.renew(bo.sign({ type: "session.renew", body: {} }) as Signed<"session.renew">)).toThrow(expect.objectContaining({ code: "KEY_EXPIRED" }));
});

test("only this computer and the named sites can sign people in", () => {
  const ok = allowedHomes("https://play.example, https://b.example:8443");
  expect(["localhost:5190", "127.0.0.1:1", "[::1]:5190", "play.example", "b.example:8443"].every(ok)).toBe(true);
  expect(["evil.example", "play.example.evil.example", "localhost.evil.example", "localhost:5190@evil.example", "b.example", ""].some(ok)).toBe(false);
});
