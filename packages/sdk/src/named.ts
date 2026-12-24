/**
 * A name that is signed together with a transaction. A passkey signs a whole Soroban authorization entry, and the
 * entry's nonce may be any number that wasn't used before. So the nonce is made from the name: whoever sends the call
 * on can check that this account signed for this very name. No second prompt, and no contract has to know about it.
 */
import { hash, xdr } from "@stellar/stellar-sdk";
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

/** The account whose entry has the nonce of this name, or null. Whether it is signed is for the network to say. */
export function namedBy(auth: xdr.SorobanAuthorizationEntry[], n: Named): string | null {
  for (const e of auth) {
    const c = credentials(e);
    const who = c && credentialAddress(e);
    if (who && BigInt(String(c.nonce)) === nameNonce(who, n)) return who;
  }
  return null;
}

/** What came with a call as its name, if it has the form of one. */
export const isNamed = (n: unknown): n is Named =>
  typeof n === "object" && n !== null && Object.keys(n).length === 2 && typeof (n as Named).name === "string" && (n as Named).name.length <= 200 && /^[0-9a-f]{32}$/.test(String((n as Named).salt));
