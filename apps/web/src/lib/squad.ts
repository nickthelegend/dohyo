/**
 * Squad signing: each member signs the vault's auth entry with their own
 * passkey, in their own browser. Partial signatures meet in the server inbox;
 * at two of three the relay submits and the OZ threshold policy checks them
 * on chain. smart-account-kit's signAuthEntryWithSigners does the digest and
 * the merge; this file supplies a WebAuthn signer for it.
 */
import { p256 } from "@noble/curves/nist.js";
import { Address, rpc, xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, createWebAuthnSigner, signAuthEntryWithSigners, type AuthDigestSigner, type SmartAccountKit } from "smart-account-kit";
import { TESTNET, hostCall, type Tx } from "@agon/sdk";
import { api } from "./server";

export interface SquadMember {
  address: string;
  name: string;
  credentialId: string;
  publicKey: string;
}
export interface Squad {
  id: string;
  name: string;
  vault: string;
  members: SquadMember[];
  threshold: number;
  deployTx: string;
  createdAt: number;
}
export interface Proposal {
  id: string;
  squad: string;
  summary: string;
  func: string;
  auth: string;
  otherAuth: string[];
  contextRuleIds: number[];
  expiration: number;
  signers: string[];
  status: "collecting" | "submitted" | "failed";
  hash?: string;
  error?: string;
  createdBy: string;
  createdAt: number;
}

/** The vault's default context rule (created by the constructor). */
export const DEFAULT_RULE = 0;
const SCHEME = KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash];
const rpcServer = new rpc.Server(TESTNET.rpcUrl);

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));

/** This browser's passkey for the connected account, as a squad member record. */
export async function myMember(kit: SmartAccountKit, address: string, name: string): Promise<SquadMember> {
  const creds = await kit.credentials.getAll();
  const c = creds.find((x) => x.contractId === address) ?? creds.find((x) => x.isPrimary);
  if (!c) throw new Error("This browser doesn't hold the passkey for your account. Sign in on the device you created it on.");
  return { address, name, credentialId: c.credentialId, publicKey: hex(c.publicKey) };
}

/** A WebAuthn AuthDigestSigner: asks the browser's passkey to sign the 32-byte digest. */
export function passkeySigner(m: SquadMember): AuthDigestSigner {
  const signer = createWebAuthnSigner(TESTNET.oz.webauthnVerifier, fromHex(m.publicKey), m.credentialId);
  return {
    signer,
    async signAuthDigest(digest: Uint8Array) {
      const cred = (await navigator.credentials.get({
        publicKey: {
          challenge: new Uint8Array(digest),
          rpId: location.hostname,
          allowCredentials: [{ id: fromB64url(m.credentialId), type: "public-key" }],
          userVerification: "required",
          timeout: 120_000,
        },
      })) as PublicKeyCredential | null;
      if (!cred) throw new Error("The passkey prompt was cancelled.");
      const r = cred.response as AuthenticatorAssertionResponse;
      // DER -> 64-byte compact, low-S (the verifier rejects high-S).
      const parsed = p256.Signature.fromBytes(new Uint8Array(r.signature), "der");
      const n = p256.Point.CURVE().n;
      const low = parsed.hasHighS() ? new p256.Signature(parsed.r, n - parsed.s) : parsed;
      const sig = low.toBytes("compact");
      const payload = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("authenticator_data"), val: xdr.ScVal.scvBytes(Buffer.from(r.authenticatorData)) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("client_data"), val: xdr.ScVal.scvBytes(Buffer.from(r.clientDataJSON)) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(Buffer.from(sig)) }),
      ]);
      return Buffer.from(payload.toXDR());
    },
  };
}

function credAddress(e: xdr.SorobanAuthorizationEntry): string | null {
  const c = e.credentials;
  if (c.type === "sorobanCredentialsAddress") return Address.fromScAddress(c.address.address).toString();
  return null;
}

/** Turns a built call into a squad proposal: the vault's entry (unsigned) plus any other entries. */
export async function propose(squad: Squad, tx: Tx<unknown>, summary: string, createdBy: string): Promise<Proposal> {
  const call = hostCall(tx.built!);
  let auth = "";
  const otherAuth: string[] = [];
  for (const a of call.auth) {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
    if (credAddress(e) === squad.vault) auth = a;
    else otherAuth.push(a);
  }
  if (!auth) throw new Error("This call doesn't need the squad vault's authorisation.");
  const latest = await rpcServer.getLatestLedger();
  return api.post<Proposal>(`/squads/${squad.id}/proposals`, {
    summary,
    func: call.func,
    auth,
    otherAuth,
    contextRuleIds: [DEFAULT_RULE],
    expiration: latest.sequence + 720, // ~1 hour for the other members to sign
    signers: [],
    createdBy,
  });
}

/** Adds this member's passkey signature to a proposal; the server relays at the threshold. */
export async function cosign(squad: Squad, pr: Proposal, me: SquadMember): Promise<Proposal> {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(pr.auth, "base64");
  const signed = await signAuthEntryWithSigners(entry, [passkeySigner(me)], {
    networkPassphrase: TESTNET.passphrase,
    authDigestScheme: SCHEME,
    contextRuleIds: pr.contextRuleIds,
    expiration: pr.expiration,
  });
  return api.post<Proposal>(`/squads/${squad.id}/proposals/${pr.id}`, { auth: signed.toXDR("base64"), signer: me.address });
}

export { b64url };
