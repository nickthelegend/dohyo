/**
 * Squad vaults: OpenZeppelin smart accounts with the three members' keys and a threshold of 2. The Squads contract
 * keeps the registry and deploys each vault itself.
 *
 * What stays off chain is collecting two signatures over one call. The vault checks them again on testnet, so nothing
 * here can move it. But a bot signs on what this file says, and people see who has signed, so a signature counts only
 * once it has been checked: made for this very call, by a key that sits in the vault.
 */
import { Account, Address, Keypair, Operation, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, parseSignerScVal, signAuthEntryWithSigners, signerToScVal, type AuthDigestSigner } from "smart-account-kit";
import { Agon, TESTNET, accountDigest, accountSignatures, botLimit, credentialAddress, gameAt, holdsKey, patient, ruleIdsFor, secondKeySeat, server as testnet, signedDigest } from "@dohyo/sdk";
import { squadBots } from "./squad-bots.ts";
import type { Proposal } from "./store.ts";
import { refuse } from "./social/errors.ts";

/** Any two of the three, fixed by the Squads contract. */
export const THRESHOLD = 2;

/** What the signing inbox needs to know about a squad, from the Squads contract. */
export interface VaultSquad {
  id: string;
  name: string;
  vault: string;
  members: string[];
  /** Seats declared by this or earlier servers, including a bot key listed under another address. */
  bots?: Set<string>;
  /** The founder can submit this seat’s signature after signing by passkey. */
  second?: { founder: string; address: string };
  /** Whose key is whose, by the key as the vault names it (base64 XDR). */
  keys: Map<string, string>;
}

export function memberSeats(squad: VaultSquad, local: (address: string) => boolean) {
  return squad.members.filter((a) => !local(a) && !squad.bots?.has(a));
}

/** The key of a seat, as the vault the contract deployed names it. */
export const seatKey = (key: Uint8Array): string =>
  signerToScVal({ tag: "External", values: [key.length === 32 ? TESTNET.oz.ed25519Verifier : TESTNET.oz.webauthnVerifier, Buffer.from(key)] }).toXDR("base64");

const reads = new Agon();
export async function findSquad(id: string): Promise<VaultSquad | null> {
  if (!/^[1-9]\d{0,8}$/.test(id)) return null;
  try {
    const s = await reads.squads.get(BigInt(id));
    const bots = new Set((await squadBots(s.members, reads.season)).map((m) => m.address));
    const second = secondKeySeat(s);
    return {
      id, name: s.name, vault: s.vault ?? "",
      members: s.members.map((m) => m.address),
      bots,
      second: second && bots.size === 1 && bots.has(s.members[1].address) ? { founder: s.founder, address: second.address } : undefined,
      keys: new Map(s.members.map((m) => [seatKey(m.key), m.address])),
    };
  } catch (e) {
    if (/NoSuchSquad/.test((e as Error).message)) return null;
    throw e;
  }
}

/** Whether testnet agrees: the vault lists this key today, and the key's own verifier contract accepts the signature. */
export async function chainAccepts(vault: string, signer: string, digest: Uint8Array, signature: Uint8Array): Promise<boolean> {
  const key = xdr.ScVal.fromXDR(signer, "base64");
  const [, verifier, data] = scValToNative(key) as [string, string, Uint8Array];
  const args = [Buffer.from(digest), Buffer.from(data), Buffer.from(signature)].map((b) => xdr.ScVal.scvBytes(b));
  const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeContractFunction({ contract: verifier, function: "verify", args }))
    .setTimeout(60)
    .build();
  const [sim, listed] = await Promise.all([patient(() => testnet.simulateTransaction(tx)), holdsKey(vault, { key: signer, rules: [0] })]);
  return listed && !rpc.Api.isSimulationError(sim) && !!sim.result && scValToNative(sim.result.retval) === true;
}

/* ---- what a vote is about ---- */

/** A fight with the squad's stake, or XLM leaving the vault for somebody. */
export type VoteKind = "fight" | "payment";

/**
 * What kind of call the vault would authorise, or null if this app doesn't make such a call. Reads the entry that gets
 * signed, all of it, and wants the transaction to be that same call.
 */
export function voteKind(func: string, entry: xdr.SorobanAuthorizationEntry, vault: string): VoteKind | null {
  try {
    const root = read(entry.rootInvocation);
    const f = xdr.HostFunction.fromXDR(func, "base64");
    if (credentialAddress(entry) !== vault || !root || f.type !== "hostFunctionTypeInvokeContract" || f.invokeContract.toXDR("base64") !== root.xdr) return null;
    const under = entry.rootInvocation.subInvocations.map(read);
    if (root.contract === TESTNET.xlm && root.fn === "transfer") {
      const [from, to, amount] = f.invokeContract.args;
      const payment = root.args.length === 3 && from.type === "scvAddress" && to.type === "scvAddress" && amount.type === "scvI128";
      return payment && root.args[0] === vault && typeof root.args[2] === "bigint" && root.args[2] > 0n && !under.length ? "payment" : null;
    }
    const [stake] = under;
    if (gameAt(root.contract)?.game !== "clash" || !((root.fn === "open" && root.args[0] === vault) || (root.fn === "join" && root.args[1] === vault))) return null;
    // The stake goes to the Clash contract, and nothing else goes with it.
    const one = under.length === 1 && stake?.leaf && stake.contract === TESTNET.xlm && stake.fn === "transfer";
    return one && stake.args[0] === vault && stake.args[1] === root.contract ? "fight" : null;
  } catch {
    return null;
  }
}
function read(i: xdr.SorobanAuthorizedInvocation) {
  const f = i.function;
  if (f.type !== "sorobanAuthorizedFunctionTypeContractFn") return null;
  const c = f.contractFn;
  return { xdr: c.toXDR("base64"), contract: Address.fromScAddress(c.contractAddress).toString(), fn: String(c.functionName), args: c.args.map((a) => scValToNative(a) as unknown), leaf: !i.subInvocations.length };
}

/** What a fight takes out of the vault: the one XLM transfer the signature allows inside the call. In stroops. */
export function stakeOf(entry: xdr.SorobanAuthorizationEntry): bigint | null {
  const pays = entry.rootInvocation.subInvocations.map(read).find((c) => c?.contract === TESTNET.xlm && c.fn === "transfer");
  return pays ? (pays.args[2] as bigint) : null;
}

/** For a verified payment, the exact Stellar destination in the signed invocation. */
export function paysSeat(entry: xdr.SorobanAuthorizationEntry, who: string): boolean {
  const f = entry.rootInvocation.function;
  return f.type === "sorobanAuthorizedFunctionTypeContractFn" && f.contractFn.args[1]?.toXDR("base64") === new Address(who).toScVal().toXDR("base64");
}

/** The vault's signer, not the request body, determines whether this was a passkey. */
export function isPasskey(signer: string): boolean {
  const key = parseSignerScVal(xdr.ScVal.fromXDR(signer, "base64"));
  return key.tag === "External" && key.values[0] === TESTNET.oz.webauthnVerifier;
}

/** A regular squad's bot can help one person with a small fight. Old payouts have a separate check. */
export function botFollows(kind: VoteKind, seats: string[], signed: string[], big: boolean): boolean {
  return seats.length >= THRESHOLD && kind === "fight" && !big && seats.some((a) => signed.includes(a));
}
/** Why a stake is too big for one person and a bot, or undefined if it isn't. `spent`: what bots followed in the last 24 hours. */
export function tooBig(stake: bigint, held: bigint, spent: bigint): string | undefined {
  const limit = botLimit(held);
  if (stake > limit) return "Above the bot’s stake limit. Two member keys must sign.";
  if (stake + spent > limit) return "Above the bot’s daily limit. Two member keys must sign.";
}

/* ---- signatures ---- */

const parse = (entry: string) => xdr.SorobanAuthorizationEntry.fromXDR(entry, "base64");
const parts = (e: xdr.SorobanAuthorizationEntry) => (e.credentials.type === "sorobanCredentialsAddress" ? e.credentials.address : e.credentials.type === "sorobanCredentialsAddressV2" ? e.credentials.addressV2 : null);
/** The signatures an entry carries, by key. */
export const signatures = (entry: string) => accountSignatures(parts(parse(entry))?.signature ?? xdr.ScVal.scvVoid());

/** An entry as the members will sign it, with whatever its proposer had put in the signature's place taken out. */
export function unsigned(entry: xdr.SorobanAuthorizationEntry): string {
  const c = parts(entry) ?? refuse("BAD_INPUT", "That isn't a call by this squad's vault.");
  const bare = new xdr.SorobanAddressCredentials({ address: c.address, nonce: c.nonce, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() });
  const kind = xdr.SorobanCredentials;
  const credentials = entry.credentials.type === "sorobanCredentialsAddress" ? kind.sorobanCredentialsAddress(bare) : kind.sorobanCredentialsAddressV2(bare);
  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: entry.rootInvocation }).toXDR("base64");
}
export const rulesOf = (entry: xdr.SorobanAuthorizationEntry) => ruleIdsFor(entry, 0);

type Signable = Pick<Proposal, "auth" | "contextRuleIds" | "expiration">;
/**
 * The one signature somebody adds to a vote. It is checked against the vote as it is kept here. The rest of what was
 * sent isn't used, so a different call, another end date or a missing signature in it changes nothing.
 */
export function addedSignature(pr: Signable, sent: string): { signer: string; signature: Uint8Array; digest: Uint8Array } {
  let next: Map<string, Uint8Array>;
  try {
    next = signatures(sent);
  } catch {
    return refuse("BAD_INPUT", "That isn't a signed vote.");
  }
  const had = signatures(pr.auth);
  const fresh = [...next].filter(([k, v]) => !(had.has(k) && Buffer.from(had.get(k)!).equals(v)));
  if (!fresh.length) refuse("BAD_INPUT", next.size ? "This key has signed already." : "There is no signature in this.");
  if (fresh.length > 1) refuse("BAD_INPUT", "One signature at a time.");
  const [[signer, signature]] = fresh;
  if (had.has(signer)) refuse("BAD_INPUT", "This key has signed already.");
  const digest = accountDigest(parse(pr.auth), pr.expiration, pr.contextRuleIds);
  if (signedDigest(xdr.ScVal.fromXDR(signer, "base64"), digest, signature) === null) refuse("BAD_SIGNATURE", WRONG);
  return { signer, signature, digest };
}
export const WRONG = "That signature isn't for this vote, so it doesn't count. Load the page again and sign what it shows.";

/** The vote's entry with one more signature in it, in the form the vault wants. */
const put = (pr: Signable, by: AuthDigestSigner): Promise<string> =>
  signAuthEntryWithSigners(pr.auth, [by], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: pr.contextRuleIds, expiration: pr.expiration });
export const withSignature = (pr: Signable, signer: string, signature: Uint8Array) => put(pr, { signer: parseSignerScVal(xdr.ScVal.fromXDR(signer, "base64")), signAuthDigest: () => Buffer.from(signature) });
/** Signs a vote with a plain key: a house bot's, or a script's. */
export const signWithKey = (pr: Signable, kp: Keypair) => put(pr, new Ed25519Signer(kp as never, TESTNET.oz.ed25519Verifier));
