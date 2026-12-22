/**
 * Squads live in the Squads contract: members, invites, record, and the 2-of-3 vault it deploys on the third
 * join. This file reads them, makes invite links, and collects signatures.
 *
 * Signing: each member signs the vault's auth entry with their own
 * passkey, in their own browser. Partial signatures meet in the server inbox;
 * at two of three the relay submits and the OZ threshold policy checks them
 * on chain. smart-account-kit's signAuthEntryWithSigners does the digest and
 * the merge; this file supplies a WebAuthn signer for it.
 */
import { p256 } from "@noble/curves/nist.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { rpc, xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, createWebAuthnSigner, signAuthEntryWithSigners, type AuthDigestSigner, type SmartAccountKit } from "smart-account-kit";
import { TESTNET, credentialAddress, inviteMessage, ruleIdsFor, hostCall, type SquadOnChain, type Tx } from "@agon/sdk";
import v1 from "../../../../deployments/squads-v1.json";
import { agon } from "./arena";
import { api } from "./server";

export interface SquadMember {
  address: string;
  name: string;
  /** Empty for a seat held by a plain ed25519 key, which is how the house bots sign. */
  credentialId: string;
  publicKey: string;
}
export interface Squad {
  /** The Squads contract's number for it. */
  id: string;
  name: string;
  founder: string;
  /** Empty until the third member joins. */
  vault: string;
  members: SquadMember[];
  createdAt: number;
  /** The vault's deploy transaction, for the squads taken over from v1. */
  deployTx?: string;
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

function fromChain(s: SquadOnChain): Squad {
  return {
    id: String(s.id),
    name: s.name,
    founder: s.founder,
    vault: s.vault ?? "",
    createdAt: Number(s.created_at) * 1000,
    deployTx: v1.squads.find((x) => x.vault === s.vault)?.deployTx,
    members: s.members.map((m) => {
      const key = new Uint8Array(m.key);
      return { address: m.address, name: m.name.replace(/ \(house bot\)$/, ""), publicKey: hex(key.length === 32 ? key : key.slice(0, 65)), credentialId: key.length === 32 ? "" : b64url(key.slice(65)) };
    }),
  };
}

export async function allSquads(): Promise<Squad[]> {
  const out: SquadOnChain[] = [];
  let before = 0n;
  while (out.length < 200) {
    const page = await agon.squads.list(before, 25);
    out.push(...page);
    if (page.length < 25) break;
    before = BigInt(page[page.length - 1].id);
  }
  return out.map(fromChain);
}

/** A squad by its number, or by an old v1 link, which leads to the same vault. */
export async function loadSquad(id: string): Promise<Squad> {
  if (/^\d{1,9}$/.test(id) && !v1.squads.some((x) => x.id === id)) return fromChain(await agon.squads.get(BigInt(id)));
  const vault = v1.squads.find((x) => x.id === id)?.vault;
  const n = vault ? await agon.squads.ofVault(vault) : undefined;
  if (n === undefined) throw new Error(`There is no squad "${id}".`);
  return fromChain(await agon.squads.get(n));
}

/* ---- invites: the link carries a one-time key, and only someone holding it can take a seat ---- */
const inviteKey = (id: string) => `agon:invite:${id}`;
const seedOf = (k: string) => {
  const b = fromB64url(k);
  if (b.length !== 32) throw new Error("This invite link is damaged. Ask for a new one.");
  return b;
};
/** The invite this browser holds for a squad: from the link it was opened with, or because it started the squad. */
export function inviteFor(id: string): string | null {
  const link = /[#&]k=([\w-]{43})/.exec(location.hash)?.[1];
  try {
    if (link) localStorage.setItem(inviteKey(id), link);
    return link ?? localStorage.getItem(inviteKey(id));
  } catch {
    return link ?? null;
  }
}
export const inviteLink = (id: string, key: string) => `${location.origin}/squads/${id}#k=${key}`;

const keyBytes = (m: SquadMember) => new Uint8Array([...fromHex(m.publicKey), ...fromB64url(m.credentialId)]);

/** Starts a squad on chain and returns its number. */
export async function startSquad(name: string, me: SquadMember, sendNew: (tx: Tx<unknown>, label: (id: string) => string) => Promise<string>): Promise<string> {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const tx = await agon.squads.create({ founder: me.address, name, memberName: me.name || "Fighter", key: keyBytes(me), invite: ed25519.getPublicKey(seed) });
  const id = await sendNew(tx, (n) => `Started squad #${n}, ${name}`);
  localStorage.setItem(inviteKey(id), b64url(seed));
  return id;
}

/** Replaces a forming squad's invite. The old link stops working on chain. */
export async function renewInvite(id: string, send: (tx: Tx<unknown>, label: string) => Promise<string>) {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  await send(await agon.squads.newInvite(BigInt(id), ed25519.getPublicKey(seed)), `New invite link for squad #${id}`);
  localStorage.setItem(inviteKey(id), b64url(seed));
}

export async function joinSquad(id: string, me: SquadMember, invite: string, send: (tx: Tx<unknown>, label: string) => Promise<string>) {
  const pass = ed25519.sign(inviteMessage(BigInt(id), me.address), seedOf(invite));
  await send(await agon.squads.join({ id: BigInt(id), who: me.address, name: me.name || "Fighter", key: keyBytes(me), pass }), `Joined squad #${id}`);
}

/** Gives the empty seats to house bots: signs each of them a pass, and the server has them join. */
export async function fillWithHouse(id: string, invite: string, bots: { address: string }[]) {
  const seed = seedOf(invite);
  const passes = Object.fromEntries(bots.map((b) => [b.address, hex(ed25519.sign(inviteMessage(BigInt(id), b.address), seed))]));
  return api.fillSquad(BigInt(id), passes);
}

/**
 * This browser's passkey for the connected account, as a squad member record. The contract keeps the name for good,
 * so it is looked up here: the button that started this may have been pressed before the player had one.
 */
export async function myMember(kit: SmartAccountKit, address: string): Promise<SquadMember> {
  const creds = await kit.credentials.getAll();
  const c = creds.find((x) => x.contractId === address) ?? creds.find((x) => x.isPrimary);
  if (!c) throw new Error("This browser doesn't hold the passkey for your account. Sign in on the device you created it on.");
  const name = (await api.names())[address] ?? "";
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

/** Turns a built call into a squad proposal: the vault's entry (unsigned) plus any other entries. */
export async function propose(squad: Squad, tx: Tx<unknown>, summary: string, createdBy: string): Promise<Proposal> {
  const call = hostCall(tx.built!);
  let auth = "";
  const otherAuth: string[] = [];
  for (const a of call.auth) {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
    if (credentialAddress(e) === squad.vault) auth = a;
    else otherAuth.push(a);
  }
  if (!auth) throw new Error("This call doesn't need the squad vault's authorisation.");
  const latest = await rpcServer.getLatestLedger();
  return api.post<Proposal>(`/squads/${squad.id}/proposals`, {
    summary,
    func: call.func,
    auth,
    otherAuth,
    contextRuleIds: ruleIdsFor(xdr.SorobanAuthorizationEntry.fromXDR(auth, "base64"), DEFAULT_RULE),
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

