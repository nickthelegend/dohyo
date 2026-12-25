/**
 * A name that is signed together with a transaction. A passkey signs a whole Soroban authorization entry, and the
 * entry's nonce may be any number that wasn't used before. So the nonce is made from the name: once a transaction has
 * used it up, this account signed for this very name. No second prompt, and no contract has to know about it.
 */
import { Address, hash, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "./network.js";
import { credentialAddress } from "./relay.js";

export interface Named {
  name: string;
  /** 16 random bytes in hex, so that the same name never makes the same nonce twice. */
  salt: string;
}

/** The nonce that stands for this name, for this account, on this network. */
export function nameNonce(account: string, { name, salt }: Named): bigint {
  return new DataView(new Uint8Array(hash(new TextEncoder().encode(["dohyo-name-v1", TESTNET.passphrase, account, salt, name].join("\n")) as never)).buffer).getBigInt64(0);
}

const credentials = (e: xdr.SorobanAuthorizationEntry) => {
  const c = e.credentials;
  return c.type === "sorobanCredentialsAddress" ? c.address : c.type === "sorobanCredentialsAddressV2" ? c.addressV2 : null;
};

/** The same entry, not signed yet, with the nonce of a name. Null for one that isn't this account's own. */
export function withName(e: xdr.SorobanAuthorizationEntry, account: string, n: Named): xdr.SorobanAuthorizationEntry | null {
  const c = credentials(e);
  if (!c || credentialAddress(e) !== account) return null;
  const now = new xdr.SorobanAddressCredentials({ address: c.address, nonce: nameNonce(account, n), signatureExpirationLedger: c.signatureExpirationLedger, signature: c.signature });
  return new xdr.SorobanAuthorizationEntry({
    credentials: e.credentials.type === "sorobanCredentialsAddress" ? xdr.SorobanCredentials.sorobanCredentialsAddress(now) : xdr.SorobanCredentials.sorobanCredentialsAddressV2(now),
    rootInvocation: e.rootInvocation,
  });
}

/** The account whose entry has the nonce of this name, or null. That says nothing yet about a signature: `usedName` does. */
export function namedBy(auth: xdr.SorobanAuthorizationEntry[], n: Named): string | null {
  for (const e of auth) {
    const c = credentials(e);
    const who = c && credentialAddress(e);
    if (who && BigInt(String(c.nonce)) === nameNonce(who, n)) return who;
  }
  return null;
}

/**
 * Whether this very transaction used up the nonce of this name, from what it changed in the ledger. Only then did the
 * network check the account's signature. An entry that the call doesn't need is ignored, signed or not, and the call
 * goes through all the same. Throws when the changes can't be read.
 */
export function usedName(meta: xdr.TransactionMeta | undefined, account: string, n: Named): boolean {
  const operations = meta?.type === "v4" ? meta.v4.operations : meta?.type === "v3" ? meta.v3.operations : null;
  if (!operations) throw new Error(`what the transaction changed can't be read (${meta?.type ?? "nothing came"})`);
  const nonce = nameNonce(account, n);
  return operations.some((o) => o.changes.some((c) => {
    if (c.type !== "ledgerEntryCreated" || c.created.data.type !== "contractData") return false;
    const { contract, key } = c.created.data.contractData;
    return key.type === "scvLedgerKeyNonce" && BigInt(String(key.nonceKey.nonce)) === nonce && Address.fromScAddress(contract).toString() === account;
  }));
}

/** What came with a call as its name, if it has the form of one. */
export const isNamed = (n: unknown): n is Named =>
  typeof n === "object" && n !== null && Object.keys(n).length === 2 && typeof (n as Named).name === "string" && (n as Named).name.length <= 200 && /^[0-9a-f]{32}$/.test(String((n as Named).salt));
