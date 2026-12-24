/**
 * Fee-sponsored submission. The player signs only Soroban auth entries (passkey,
 * session key or keypair); the Dohyo relay (or the OZ relayer, same protocol)
 * wraps the host function in a tx it pays for. Simulate with a source that is
 * not the player so the player's auth comes back as an address credential.
 */
import { Address, contract, xdr, Keypair, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET } from "./network.js";
import { AgonError } from "./errors.js";

export interface HostCall {
  func: string;
  auth: string[];
  /** The name that one of these entries was signed for (named.ts). */
  named?: { name: string; salt: string };
}

export interface RelayResponse {
  success: boolean;
  data?: { hash: string; status: string; ledger?: number };
  error?: string;
  code?: string;
}

/** The invokeHostFunction op of a built tx as { func, auth } base64 XDR. */
export function hostCall(tx: Transaction | string): HostCall {
  const t = typeof tx === "string" ? (TransactionBuilder.fromXDR(tx, TESTNET.passphrase) as Transaction) : tx;
  const op = t.operations[0];
  if (!op || op.type !== "invokeHostFunction") throw new AgonError("not a contract call");
  return {
    func: op.func.toXDR("base64"),
    auth: (op.auth ?? []).map((a: xdr.SorobanAuthorizationEntry) => a.toXDR("base64")),
  };
}

/**
 * The address an auth entry authorises for, across every address-credential
 * variant (v1, V2 and with-delegates). Simulation on current testnet returns V2,
 * so matching only the v1 type silently skips the entry.
 */
export function credentialAddress(a: xdr.SorobanAuthorizationEntry): string | null {
  const c = a.credentials;
  if (c.type === "sorobanCredentialsAddress") return Address.fromScAddress(c.address.address).toString();
  if (c.type === "sorobanCredentialsAddressV2") return Address.fromScAddress(c.addressV2.address).toString();
  if (c.type === "sorobanCredentialsAddressWithDelegates") return Address.fromScAddress(c.addressWithDelegates.addressCredentials.address).toString();
  return null;
}

/**
 * OZ smart accounts take one context rule id per auth context, and every node
 * of the entry's invocation tree is a context (a deposit is rooms.deposit plus
 * the XLM transfer under it, so two). Returns `ruleId` repeated that many times.
 */
export function ruleIdsFor(a: xdr.SorobanAuthorizationEntry, ruleId: number): number[] {
  const count = (inv: xdr.SorobanAuthorizedInvocation): number => 1 + inv.subInvocations.reduce((n, s) => n + count(s), 0);
  return Array.from({ length: count(a.rootInvocation) }, () => ruleId);
}

/** A built call as a squad's vote: the vault's own auth entry for two members to sign, and whatever else the call needs. */
export function vaultCall(tx: contract.AssembledTransaction<unknown>, vault: string) {
  const { func, auth: all } = hostCall(tx.built!);
  const entries = all.map((x) => xdr.SorobanAuthorizationEntry.fromXDR(x, "base64"));
  const i = entries.findIndex((e) => credentialAddress(e) === vault);
  if (i < 0) throw new AgonError("This call doesn't need the squad vault's authorisation.");
  // The vault's default rule, made with it: any two of its three signers.
  return { func, auth: all[i], otherAuth: all.filter((_, k) => k !== i), contextRuleIds: ruleIdsFor(entries[i], 0) };
}

export async function relay(url: string, call: HostCall): Promise<RelayResponse & { data: NonNullable<RelayResponse["data"]> }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(call),
    });
  } catch (e) {
    throw new AgonError(`The server that sends this isn't answering. Try again in a minute. (${url}: ${(e as Error).message})`);
  }
  const body = (await res.json().catch(() => ({}))) as RelayResponse;
  if (!body.success || !body.data) throw new AgonError(`relay refused (${body.code ?? res.status}): ${body.error ?? "no detail"}`);
  return body as RelayResponse & { data: NonNullable<RelayResponse["data"]> };
}

/** Signs a player's auth entries with a Stellar keypair (scripts and tests). */
export async function signAuthWithKeypair(tx: contract.AssembledTransaction<unknown>, kp: Keypair) {
  const signer = contract.basicNodeSigner(kp, TESTNET.passphrase);
  await tx.signAuthEntries({ address: kp.publicKey(), signAuthEntry: signer.signAuthEntry });
  return hostCall(tx.built!);
}
