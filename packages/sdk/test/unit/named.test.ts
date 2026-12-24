import { expect, test } from "vitest";
import { Keypair, authorizeEntry, xdr } from "@stellar/stellar-sdk";
import { TESTNET, credentialAddress, isNamed, nameNonce, namedBy, signedByServer, webAuthEntry, withName } from "../../src/index.js";

const SALT = "00112233445566778899aabbccddeeff";
const ACCOUNT = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6";
const entry = (who: string) => webAuthEntry(who, { a: "1" }, 5n);

test("a name, an account and a salt make one nonce, and any other of them makes another", () => {
  const n = nameNonce(ACCOUNT, { name: "Haru", salt: SALT });
  expect(nameNonce(ACCOUNT, { name: "Haru", salt: SALT })).toBe(n);
  expect(n).toBeGreaterThanOrEqual(-(2n ** 63n));
  expect(n).toBeLessThan(2n ** 63n);
  const others = [nameNonce(ACCOUNT, { name: "haru", salt: SALT }), nameNonce(ACCOUNT, { name: "Haru", salt: SALT.replace("0", "1") }), nameNonce(Keypair.random().publicKey(), { name: "Haru", salt: SALT })];
  expect(new Set([n, ...others]).size).toBe(4);
});

test("an entry takes the name's nonce and keeps everything else, also on its way through XDR", () => {
  const before = entry(ACCOUNT);
  const e = xdr.SorobanAuthorizationEntry.fromXDR(withName(before, ACCOUNT, { name: "Zoë O'Neil", salt: SALT })!.toXDR("base64"), "base64");
  expect(credentialAddress(e)).toBe(ACCOUNT);
  expect(e.rootInvocation.toXDR("base64")).toBe(before.rootInvocation.toXDR("base64"));
  expect(e.credentials.type).toBe(before.credentials.type);
  expect(namedBy([entry(ACCOUNT), e], { name: "Zoë O'Neil", salt: SALT })).toBe(ACCOUNT);
  expect(namedBy([e], { name: "Zoe O'Neil", salt: SALT })).toBeNull();
  expect(namedBy([before], { name: "Zoë O'Neil", salt: SALT })).toBeNull();
  expect(withName(before, Keypair.random().publicKey(), { name: "Haru", salt: SALT })).toBeNull();
});

test("a signature made for one name is worth nothing with another", async () => {
  const kp = Keypair.random();
  const who = kp.publicKey();
  const signed = await authorizeEntry(withName(entry(who), who, { name: "Haru", salt: SALT })!, kp, 100, TESTNET.passphrase);
  expect(signedByServer(signed, who)).toBe(true);
  expect(namedBy([signed], { name: "Haru", salt: SALT })).toBe(who);
  const swapped = withName(signed, who, { name: "Emi", salt: SALT })!;
  expect(namedBy([swapped], { name: "Emi", salt: SALT })).toBe(who);
  expect(signedByServer(swapped, who)).toBe(false); // which testnet finds out before anybody is called Emi
});

test("only a name and a salt are taken", () => {
  expect(isNamed({ name: "Haru", salt: SALT })).toBe(true);
  for (const n of [null, "Haru", {}, { name: "Haru" }, { name: 5, salt: SALT }, { name: "Haru", salt: "zz" }, { name: "Haru", salt: SALT, more: 1 }, { name: "x".repeat(201), salt: SALT }]) expect(isNamed(n)).toBe(false);
});
