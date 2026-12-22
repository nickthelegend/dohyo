/** A squad for a script: a throwaway plain key, two house bots in the other seats, and signing its votes. */
import { ed25519 } from "@noble/curves/ed25519.js";
import { Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import { Agon, TESTNET, inviteMessage, sendWithKeypair } from "../packages/sdk/dist/index.js";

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

/** Starts a squad, seats two house bots, which makes the contract deploy the vault, and puts XLM in it. */
export async function makeSquad(me: Keypair, name: string, xlm: bigint, server: Server, log: Log): Promise<{ id: string; vault: string }> {
  const who = me.publicKey();
  const agon = new Agon(who);
  const invite = ed25519.utils.randomSecretKey();
  const tx = await agon.squads.create({ founder: who, name, memberName: "Solo", key: me.rawPublicKey(), invite: ed25519.getPublicKey(invite) });
  const { hash, result: id } = await sendWithKeypair<bigint>(agon.squads.h, tx, me);
  log(`Started squad #${id}, ${name}`, hash);
  const { bots } = await server<{ bots: { address: string }[] }>("/house");
  const passes = Object.fromEntries(bots.map((b) => [b.address, Buffer.from(ed25519.sign(inviteMessage(id, b.address), invite)).toString("hex")]));
  const { hashes } = await server<{ hashes: string[] }>(`/house/squad/${id}`, { passes });
  hashes.forEach((h, i) => log(i === 1 ? `The third seat filled and the contract deployed the vault of squad #${id}` : `A house bot took a seat in squad #${id}`, h));
  const vault = (await agon.squads.get(id)).vault!;

  const net = new rpc.Server(TESTNET.rpcUrl);
  const pay = await net.prepareTransaction(
    new TransactionBuilder(await net.getAccount(who), { fee: "100000", networkPassphrase: TESTNET.passphrase })
      .addOperation(new Contract(TESTNET.xlm).call("transfer", new Address(who).toScVal(), new Address(vault).toScVal(), nativeToScVal(xlm * XLM, { type: "i128" })))
      .setTimeout(60)
      .build(),
  );
  pay.sign(me);
  const paid = await net.sendTransaction(pay);
  const landed = await net.pollTransaction(paid.hash, { attempts: 30 });
  if (landed.status !== "SUCCESS") throw new Error(`funding the vault: ${landed.status} ${paid.hash}`);
  log(`Put ${xlm} XLM in the vault of squad #${id}`, paid.hash);
  return { id: String(id), vault };
}

/** Signs a squad's vote with this key. A house bot in the squad adds the second signature and the relay sends it. */
export async function signVote(me: Keypair, squad: string, pr: Vote, server: Server): Promise<string> {
  const auth = await signAuthEntryWithSigners(pr.auth, [new Ed25519Signer(me as never, TESTNET.oz.ed25519Verifier)], {
    networkPassphrase: TESTNET.passphrase,
    authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash],
    contextRuleIds: pr.contextRuleIds,
    expiration: pr.expiration,
  });
  const done = await server<Vote>(`/squads/${squad}/proposals/${pr.id}`, { auth, signer: me.publicKey() });
  if (done.status !== "submitted") throw new Error(`${pr.summary}: ${done.error ?? done.status}`);
  return done.hash!;
}
