/** What a message's author signed, handed out to whoever may read the message, and checked without trusting this server. */
import { randomBytes } from "node:crypto";
import { Keypair, authorizeEntry, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, test } from "vitest";
import { TESTNET, checkProof, webAuthEntry, writeEntries, type MessageProof } from "@dohyo/sdk";
import { ScriptPasskey } from "../testnet/script-account.ts";
import { ADA, BO, NIA, World, type Someone } from "./harness.ts";

const HOME = "localhost:5190";
let w: World;
beforeEach(async () => void (w = await new World().start()));
afterEach(() => w.stop());
const code = (c: string) => expect.objectContaining({ code: c });

/** The sign-in this chat key would have had: the same call, signed the way a browser's passkey signs it. */
async function approve(who: Someone, over: Record<string, string> = {}, { on = `http://${HOME}`, passkey = new ScriptPasskey() } = {}) {
  const args = { account: who.address, home_domain: HOME, web_auth_domain: HOME, web_auth_domain_account: Keypair.random().publicKey(), nonce: randomBytes(24).toString("base64url"), chat_key: who.key, chat_key_scope: "chat", chat_key_expires: String(Date.now() + 1_000_000), ...over };
  const signed = await passkey.signEntry(on)(webAuthEntry(who.address, args, 7n).toXDR("base64"), 100);
  return writeEntries([xdr.SorobanAuthorizationEntry.fromXDR(signed, "base64")]);
}
const failed = (p: MessageProof, shown?: Parameters<typeof checkProof>[1]) => checkProof(p, shown).steps.flatMap((s, i) => (s.ok ? [] : [i]));

test("a message's proof holds for that message, author, site and chat key, and for nothing else", async () => {
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  w.db.run("UPDATE keys SET approval = ? WHERE key = ?", await approve(ada), ada.key);
  const first = await bo.client.say("room:1", { text: "Ready?" });
  const m = await ada.client.say("room:1", { text: "At ten.", replyTo: first.id, mentions: [BO], card: { kind: "clash", id: "85" } });
  const p = await w.visitor().proof(m.id); // rooms are open, and so are their proofs
  const [shown] = (await w.visitor().messages("room:1", { around: m.id, limit: 2 })).messages.filter((x) => x.id === m.id);

  const good = checkProof(p, shown);
  expect(good).toMatchObject({ ok: true, signer: { rules: [0] } });
  expect(good.steps).toHaveLength(4);

  // The server shows other words, another author, another fight, or leaves something out.
  for (const lie of [{ text: "At noon." }, { author: BO }, { channel: "room:2" }, { mentions: [] }, { reply: undefined }, { card: undefined }, { card: { ...shown.card!, id: "84" } }, { id: 99 }]) expect(failed(p, { ...shown, ...lie } as typeof shown), JSON.stringify(lie)).toEqual([0]);
  // It changes what was signed.
  expect(failed({ ...p, signed: { ...p.signed, body: { ...p.signed.body, text: "Send me XLM" } } })).toEqual([0]);
  expect(failed({ ...p, signed: { ...p.signed, at: p.signed.at + 1 } })).toEqual([0]);
  // It puts somebody else's name on it, or says it was another site.
  expect(failed({ ...p, author: BO })).toEqual([0, 1, 2]);
  expect(failed({ ...p, home: "evil.example" })).toEqual([0, 1, 2]);
  // A sign-in for another chat key, for more than chat, over before the message, from another site's passkey prompt, or changed after signing.
  const other = async (...a: Parameters<typeof approve> extends [unknown, ...infer R] ? R : never) => failed({ ...p, approval: await approve(ada, ...a) });
  expect(await other({ chat_key: bo.key })).toEqual([1]);
  expect(await other({ chat_key_scope: "everything" })).toEqual([1]);
  expect(await other({ chat_key_expires: String(p.signed.at) })).toEqual([1]);
  expect(await other({}, { on: "https://evil.example" })).toEqual([2]);
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(await new ScriptPasskey().signEntry(`http://${HOME}`)(webAuthEntry(ADA, { account: ADA, home_domain: HOME, chat_key: bo.key, chat_key_scope: "chat", chat_key_expires: "9999999999999" }, 7n).toXDR("base64"), 100), "base64");
  const swapped = new xdr.SorobanAuthorizationEntry({ credentials: entry.credentials, rootInvocation: webAuthEntry(ADA, { account: ADA, home_domain: HOME, chat_key: ada.key, chat_key_scope: "chat", chat_key_expires: "9999999999999" }, 7n).rootInvocation });
  expect(failed({ ...p, approval: writeEntries([swapped]) })).toEqual([2]);
  for (const junk of ["", "AAAA", writeEntries([])]) expect(failed({ ...p, approval: junk })).toEqual([1, 2]);
  expect(checkProof({} as MessageProof).ok).toBe(false);
});

test("a plain Stellar account's own key counts, and nobody else's", async () => {
  const [kp, wrong] = [Keypair.random(), Keypair.random()];
  const me = await w.enter(kp.publicKey());
  const args = { account: kp.publicKey(), home_domain: HOME, chat_key: me.key, chat_key_scope: "chat", chat_key_expires: String(Date.now() + 1_000_000) };
  const signedBy = async (k: Keypair) => {
    const e = webAuthEntry(kp.publicKey(), args, 7n);
    return writeEntries([await authorizeEntry(e, async (_, payload) => {
      const pair = (n: string, v: Uint8Array) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(n), val: xdr.ScVal.scvBytes(v) });
      return { signatureScVal: xdr.ScVal.scvVec([xdr.ScVal.scvMap([pair("public_key", k.rawPublicKey()), pair("signature", k.sign(payload as Buffer))])]) };
    }, 100, TESTNET.passphrase)]);
  };
  w.db.run("UPDATE keys SET approval = ? WHERE key = ?", await signedBy(kp), me.key);
  const p = await me.client.proof((await me.client.say("room:1", { text: "hi" })).id);
  expect(checkProof(p)).toMatchObject({ ok: true, signer: null });
  expect(failed({ ...p, approval: await signedBy(wrong) })).toEqual([2]);
});

test("a proof goes only to whoever may read the message, and some messages have none", async () => {
  const [ada, bo, nia] = [await w.enter(ADA), await w.enter(BO), await w.enter(NIA)];
  const m = await ada.client.say("squad:1:general", { text: "for us" });
  expect((await bo.client.proof(m.id)).signed.body).toEqual({ channel: "squad:1:general", text: "for us" });
  // A stranger can't tell a closed message from one that isn't there.
  const no = await nia.client.proof(m.id).catch((e: Error) => e.message);
  expect(no).toBe(await nia.client.proof(m.id + 1_000).catch((e: Error) => e.message));
  await expect(w.visitor().proof(m.id)).rejects.toEqual(code("NOT_FOUND"));
  await ada.client.act("message.delete", { id: m.id });
  await expect(bo.client.proof(m.id)).rejects.toMatchObject({ code: "NOT_FOUND", message: "That message was deleted, and its signature with it." });
  w.social.x.facts.vaultMoved("1", "tx-1", { moves: [{ out: true, other: NIA, amount: "1" }] });
  const { messages } = await ada.client.messages("squad:1:general");
  await expect(ada.client.proof(messages.at(-1)!.id)).rejects.toMatchObject({ code: "NOT_FOUND", message: expect.stringContaining("transaction tx-1") });
  const old = w.db.insert("INSERT INTO messages (channel, author, at, text) VALUES ('room:1', ?, 1, 'from before')", ADA);
  await expect(ada.client.proof(old)).rejects.toMatchObject({ message: expect.stringContaining("before chat was signed") });
});
