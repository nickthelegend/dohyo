/** A squad for a script: two throwaway accounts and one house bot, and signing its votes. */
import { ed25519 } from "@noble/curves/ed25519.js";
import { Address, Contract, Keypair, authorizeEntry, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import { Agon, SocialClient, TESTNET, inviteMessage, memorySessions, sendWithKeypair, squadBot } from "../packages/sdk/dist/index.js";
import { ownAccount } from "./accounts.ts";
import { submit } from "./lib.ts";

const XLM = 10_000_000n;
export type Log = (label: string, hash?: string) => void;
export type Server = <T>(path: string, body?: unknown) => Promise<T>;
export interface Vote {
  id: string;
  summary: string;
  auth: string;
  contextRuleIds: number[];
  expiration: number;
  status: string;
  hash?: string;
  error?: string;
}

/** Signs a plain key in, as the app does with a passkey. The server wants to know whose vote it is. */
export async function enter(me: Keypair, server: string): Promise<SocialClient> {
  const client = new SocialClient({ server: `${server}/api`, sessions: memorySessions(), origin: "http://localhost:5190" });
  await client.signIn(me.publicKey(), async (entry, until) => (await authorizeEntry(xdr.SorobanAuthorizationEntry.fromXDR(entry, "base64"), me, until, TESTNET.passphrase)).toXDR("base64"));
  return client;
}

/** A bot waits with the founder. A second script account joins by invite and opens the vault. */
export async function makeSquad(me: Keypair, name: string, xlm: bigint, server: Server, log: Log): Promise<{ id: string; vault: string }> {
  const who = me.publicKey();
  const agon = new Agon(who);
  const invite = ed25519.utils.randomSecretKey();
  const tx = await agon.squads.create({ founder: who, name, memberName: "Solo", key: me.rawPublicKey(), invite: ed25519.getPublicKey(invite) });
  const { hash, result: id } = await sendWithKeypair<bigint>(agon.squads.h, tx, me);
  log(`Started squad #${id}, ${name}`, hash);
  const { bots } = await server<{ bots: { address: string }[] }>("/house");
  const bot = squadBot(id, bots);
  const pass = (address: string) => ed25519.sign(inviteMessage(id, address), invite);
  const passes = { [bot.address]: Buffer.from(pass(bot.address)).toString("hex") };
  const { hashes } = await server<{ hashes: string[] }>(`/house/squad/${id}`, { passes });
  const waiting = await agon.squads.get(id);
  if (hashes.length !== 1 || waiting.vault || waiting.members.length !== 2 || waiting.members[1].address !== bot.address) throw new Error("Expected one house bot and one open seat.");
  log(`A house bot took a seat in squad #${id}`, hashes[0]);
  const friend = await ownAccount("Squad invite script");
  const theirs = new Agon(friend.publicKey()).squads;
  const join = await theirs.join({ id, who: friend.publicKey(), name: "Script friend", key: friend.rawPublicKey(), pass: pass(friend.publicKey()) });
  const joined = await sendWithKeypair(theirs.h, join, friend);
  const vault = (await agon.squads.get(id)).vault;
  if (!vault) throw new Error("The third seat did not open the vault.");
  log(`The invited account joined and opened the vault of squad #${id}`, joined.hash);

  const paid = await submit(me, new Contract(TESTNET.xlm).call("transfer", new Address(who).toScVal(), new Address(vault).toScVal(), nativeToScVal(xlm * XLM, { type: "i128" })), "funding the vault");
  log(`Put ${xlm} XLM in the vault of squad #${id}`, paid.hash);
  return { id: String(id), vault };
}

/** Signs a squad's vote with this key. A house bot in the squad adds the second signature and the relay sends it. */
export async function signVote(me: Keypair, squad: string, pr: Vote, client: SocialClient): Promise<string> {
  const auth = await signAuthEntryWithSigners(pr.auth, [new Ed25519Signer(me as never, TESTNET.oz.ed25519Verifier)], {
    networkPassphrase: TESTNET.passphrase,
    authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash],
    contextRuleIds: pr.contextRuleIds,
    expiration: pr.expiration,
  });
  const done = await client.game<Vote>("POST", `/squads/${squad}/proposals/${pr.id}`, { auth });
  if (done.status !== "submitted") throw new Error(`${pr.summary}: ${done.error ?? done.status}`);
  return done.hash!;
}
