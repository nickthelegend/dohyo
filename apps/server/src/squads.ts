/**
 * Squad vaults: an OpenZeppelin smart account whose default context rule has
 * the three members' passkeys as signers and the OZ threshold policy set to 2.
 *
 * The Squads contract keeps the registry and deploys each vault itself. This
 * file is what stays off chain: collecting two members' signatures over one
 * auth entry. It can't move a vault; the network checks the signatures.
 * `deployVault` is the v1 path, for squads started before the contract existed.
 */
import { Address, Keypair, Operation, TransactionBuilder, rpc, xdr, hash } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import { Agon, INCLUSION_FEE, TESTNET, padFee, sendTwice } from "@agon/sdk";
import type { Proposal, Squad, SquadMember } from "./store.ts";

const reads = new Agon();

/** What the signing inbox needs to know about a squad, whichever registry it is in. */
export interface VaultSquad {
  id: string;
  vault: string;
  members: string[];
  threshold: number;
}

/** A squad by its on-chain id, or by its v1 id from the server's file. */
export async function findSquad(id: string, v1: Squad[]): Promise<VaultSquad | null> {
  const old = v1.find((s) => s.id === id);
  if (old) return { id, vault: old.vault, members: old.members.map((m) => m.address), threshold: old.threshold };
  if (!/^\d{1,9}$/.test(id)) return null;
  try {
    const s = await reads.squads.get(BigInt(id));
    return { id, vault: s.vault ?? "", members: s.members.map((m) => m.address), threshold: 2 };
  } catch (e) {
    if (/NoSuchSquad/.test((e as Error).message)) return null;
    throw e;
  }
}

function parts(entry: xdr.SorobanAuthorizationEntry) {
  const c = entry.credentials;
  if (c.type === "sorobanCredentialsAddress") return c.address;
  if (c.type === "sorobanCredentialsAddressV2") return c.addressV2;
  throw new Error("this auth entry isn't for a vault");
}

/** What the members agree to: account, nonce and the exact call. */
function terms(entry: xdr.SorobanAuthorizationEntry): string {
  const c = parts(entry);
  return [c.address.toXDR("base64"), String(c.nonce), entry.rootInvocation.toXDR("base64")].join("|");
}

/** The signatures inside an entry's AuthPayload, keyed by signer. */
export function signatures(entry: xdr.SorobanAuthorizationEntry): Map<string, string> {
  const sig = parts(entry).signature;
  const out = new Map<string, string>();
  if (sig.type !== "scvMap" || !sig.map) return out;
  const signers = sig.map.find((e) => e.key.type === "scvSymbol" && String(e.key.sym) === "signers")?.val;
  if (signers?.type === "scvMap") for (const e of signers.map ?? []) out.set(e.key.toXDR("base64"), e.val.toXDR("base64"));
  return out;
}

/**
 * Accepts a newly signed entry only if it is the same call and keeps every signature already collected.
 * Returns how many it now carries. Whether they are valid is for the vault to say, on chain.
 */
export function checkSigned(current: string, next: string): number {
  const a = xdr.SorobanAuthorizationEntry.fromXDR(current, "base64");
  const b = xdr.SorobanAuthorizationEntry.fromXDR(next, "base64");
  if (terms(a) !== terms(b)) throw new Error("this signature is for a different call");
  const before = signatures(a);
  const after = signatures(b);
  for (const [k, v] of before) if (after.get(k) !== v) throw new Error("this would drop a signature already collected; reload and sign again");
  if (after.size <= before.size) throw new Error("no new signature in this entry");
  return after.size;
}

/** Adds a house bot's signature to an entry a human member has already signed. */
export async function houseSign(pr: Proposal, kp: Keypair): Promise<string> {
  return signAuthEntryWithSigners(pr.auth, [new Ed25519Signer(kp as never, TESTNET.oz.ed25519Verifier)], {
    networkPassphrase: TESTNET.passphrase,
    authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash],
    contextRuleIds: pr.contextRuleIds,
    expiration: pr.expiration,
  });
}

function b64urlDecode(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/** Signer::External(webauthn_verifier, pubkey65 || credential_id), the kit's encoding. */
export function memberSigner(m: SquadMember): xdr.ScVal {
  const pub = Buffer.from(m.publicKey, "hex");
  if (pub.length !== 65 || pub[0] !== 4) throw new Error(`member ${m.address}: public key must be 65-byte uncompressed P-256`);
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    new Address(TESTNET.oz.webauthnVerifier).toScVal(),
    xdr.ScVal.scvBytes(Buffer.concat([pub, b64urlDecode(m.credentialId)])),
  ]);
}

export function thresholdPolicy(threshold: number): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: new Address(TESTNET.oz.thresholdPolicy).toScVal(),
      val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("threshold"), val: xdr.ScVal.scvU32(threshold) })]),
    }),
  ]);
}

export async function deployVault(relayer: Keypair, squadId: string, members: SquadMember[], threshold = 2) {
  const server = new rpc.Server(TESTNET.rpcUrl);
  const salt = hash(Buffer.from(`agon-squad:${squadId}`));
  const op = Operation.createCustomContract({
    address: new Address(relayer.publicKey()),
    wasmHash: Buffer.from(TESTNET.oz.accountWasmHash, "hex"),
    salt,
    constructorArgs: [xdr.ScVal.scvVec(members.map(memberSigner)), thresholdPolicy(threshold)],
  });
  const { sent, res } = await sendTwice(async () => {
    const account = await server.getAccount(relayer.publicKey());
    const plain = new TransactionBuilder(account, { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
    const tx = padFee(await server.prepareTransaction(plain));
    tx.sign(relayer);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") throw new Error(`vault deploy rejected: ${sent.errorResult?.toXDR("base64")}`);
    return { sent, res: await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1500 }) };
  });
  if (res.status !== "SUCCESS") throw new Error(`vault deploy ${res.status}: ${sent.hash}`);
  const vault = Address.fromScVal((res as rpc.Api.GetSuccessfulTransactionResponse).returnValue!).toString();
  return { vault, hash: sent.hash };
}
