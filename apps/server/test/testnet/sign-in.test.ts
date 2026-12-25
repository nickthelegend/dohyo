/** Sign-in against the real testnet: a real smart account, the real web-auth contract, the real passkey verifier. */
import { randomBytes } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { TESTNET, fund, openChallenge, readEntries, sealChallenge, server, stroopsToXlm, writeEntries } from "@dohyo/sdk";
import { Db } from "../../src/social/db.ts";
import { SignIn, allowedHomes } from "../../src/social/sign-in.ts";
import { ScriptPasskey, makeAccount, ourKey } from "./script-account.ts";

const HOME = "localhost:5190";
const SITE = `http://${HOME}`;
const web = ourKey();
const signIn = new SignIn(new Db(":memory:"), { web, token: randomBytes(32) }, allowedHomes("https://play.example"));
const ada = new ScriptPasskey();
let account = "";

const chatKey = () => Buffer.from(ed25519.getPublicKey(ed25519.utils.randomSecretKey())).toString("hex");
async function ask(key = chatKey(), who = account) {
  const c = await signIn.challenge({ account: who, home: HOME, chatKey: key, domain: HOME });
  return { c, key, mine: openChallenge(c, { account: who, chatKey: key, home: HOME }) };
}

beforeAll(async () => {
  const [made] = await Promise.all([makeAccount(ada), fund(server, TESTNET.friendbot, web.publicKey())]);
  account = made.address;
  console.log(`smart account ${made.address}\nmade in ${made.hash} for ${stroopsToXlm(made.fee)} XLM`);
}, 120_000);

describe("one passkey approval", () => {
  it("proves the account and opens a session for the chat key, once", async () => {
    const { c, key, mine } = await ask();
    const sealed = sealChallenge(c, account, await ada.signEntry(SITE)(mine, c.expires_ledger));
    const t = await signIn.answer(sealed);
    expect(signIn.read(t.token)).toEqual({ address: account, key, home: HOME });
    await expect(signIn.answer(sealed)).rejects.toThrow("it has been used already");
  }, 60_000);

  it("is refused by the account when another passkey signs", async () => {
    const { c, mine } = await ask();
    const thief = new ScriptPasskey();
    await expect(signIn.answer(sealChallenge(c, account, await thief.signEntry(SITE)(mine, c.expires_ledger)))).rejects.toThrow("the account didn't approve it");
    // The same, with the thief's signature filed under Ada's key.
    Object.assign(thief, { publicKey: ada.publicKey, credential: ada.credential });
    await expect(signIn.answer(sealChallenge(c, account, await thief.signEntry(SITE)(mine, c.expires_ledger)))).rejects.toThrow("the account didn't approve it");
    // And with no signature at all.
    await expect(signIn.answer(c.authorization_entries)).rejects.toThrow("the account didn't approve it");
  }, 60_000);

  it("is refused when the passkey was used on another site", async () => {
    const { c, mine } = await ask();
    await expect(signIn.answer(sealChallenge(c, account, await ada.signEntry("https://evil.example")(mine, c.expires_ledger)))).rejects.toThrow("another site");
  }, 60_000);

  it("covers the chat key: a swapped one is refused", async () => {
    const one = await ask();
    const two = await ask();
    const signed = await ada.signEntry(SITE)(one.mine, one.c.expires_ledger);
    // The server's half and nonce of one request, the account's signature from another.
    await expect(signIn.answer(sealChallenge(two.c, account, signed))).rejects.toThrow("something in it was changed");
    // Her signature put on the other request's arguments: well formed, and the account refuses it.
    const theirs = readEntries(two.c.authorization_entries);
    const c1 = xdr.SorobanAuthorizationEntry.fromXDR(signed, "base64").credentials;
    const moved = theirs.map((e) => (e.toXDR("base64") === two.mine ? new xdr.SorobanAuthorizationEntry({ credentials: c1, rootInvocation: e.rootInvocation }) : e));
    await expect(signIn.answer(writeEntries(moved))).rejects.toThrow("the account didn't approve it");
  }, 60_000);

  it("is refused for somebody else's account, and for one that isn't on testnet", async () => {
    const vault = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6"; // Ada's account of the Dec 17 demo
    const { c, mine } = await ask(chatKey(), vault);
    await expect(signIn.answer(sealChallenge(c, vault, await ada.signEntry(SITE)(mine, c.expires_ledger)))).rejects.toThrow("the account didn't approve it");
    const nobody = Keypair.random().publicKey(); // never an account
    const n = await ask(chatKey(), nobody);
    await expect(signIn.answer(n.c.authorization_entries)).rejects.toThrow(/isn't on testnet yet|didn't approve/);
  }, 60_000);
});
