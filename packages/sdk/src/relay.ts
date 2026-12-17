/**
 * Fee-sponsored submission. The player signs only Soroban auth entries (passkey,
 * session key or keypair); the Agon relay (or the OZ relayer, same protocol)
 * wraps the host function in a tx it pays for. Simulate with a source that is
 * not the player so the player's auth comes back as an address credential.
 */
import { contract, xdr, Keypair, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET } from "./network.js";
import { AgonError } from "./errors.js";

export interface HostCall {
  func: string;
  auth: string[];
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

export async function relay(url: string, call: HostCall): Promise<RelayResponse & { data: NonNullable<RelayResponse["data"]> }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(call),
    });
  } catch (e) {
    throw new AgonError(`relay unreachable at ${url}: ${(e as Error).message}`);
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
