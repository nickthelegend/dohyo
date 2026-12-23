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
import { nameFor } from "./names";
import { p256 } from "@noble/curves/nist.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, createWebAuthnSigner, signAuthEntryWithSigners, type AuthDigestSigner, type SmartAccountKit } from "smart-account-kit";
import { REHEARSAL_SQUADS, TESTNET, inviteMessage, vaultCall, type Followed, type SquadOnChain, type Tx } from "@dohyo/sdk";
import v1 from "../../../../deployments/squads-v1.json";
import { agon } from "./arena";
import { houseName } from "./demo";
import { api } from "./server";
import { social } from "./social-client";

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
  contextRuleIds: number[];
  expiration: number;
  signers: string[];
  /** Why the squad's house bot won't sign after one person, in words. */
  needsTwo?: string;
  /** A house bot signed after one person. `botLeft` adds these up. */
  followed?: Followed;
  status: "collecting" | "submitted" | "failed";
  hash?: string;
  error?: string;
  createdBy: string;
  createdAt: number;
}

const SCHEME = KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash];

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
      const joined = m.name.replace(/ \(house bot\)$/, "");
      return {
        address: m.address,
        /** A bot goes by the name it has today, not by the one it joined with. Who is a bot can arrive after this. */
        get name() {
          return houseName(m.address) ?? joined;
        },
        publicKey: hex(key.length === 32 ? key : key.slice(0, 65)),
        credentialId: key.length === 32 ? "" : b64url(key.slice(65)),
      };
    }),
  };
}

let reading: Promise<Squad[]> | null = null;
/** Every squad as it was last read, for a page that opens before its own read is back. */
export let knownSquads: Squad[] | undefined;
/** Whoever asks while a read is on its way gets that one. */
export const allSquads = (): Promise<Squad[]> => (reading ??= readSquads().then((all) => (knownSquads = all)).finally(() => (reading = null)));

async function readSquads(): Promise<Squad[]> {
  const out: SquadOnChain[] = [];
  let before = 0n;
  while (out.length < 200) {
    const page = await agon.squads.list(before, 25);
    out.push(...page);
    if (page.length < 25) break;
    before = BigInt(page[page.length - 1].id);
  }
  return out.filter((s) => !REHEARSAL_SQUADS.has(String(s.id))).map(fromChain);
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
  const name = await nameFor(address);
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

/** Puts a built call to the squad's vote. The server knows its members by their chat sign-in, and writes what the call does. */
export function propose(squad: Squad, tx: Tx<unknown>): Promise<Proposal> {
  const { func, auth, otherAuth } = vaultCall(tx, squad.vault);
  return social.game<Proposal>("POST", `/squads/${squad.id}/proposals`, { func, auth, otherAuth });
}

/** Adds this member's passkey signature to a proposal. The server checks it, and relays at the threshold. */
export async function cosign(squad: Squad, pr: Proposal, me: SquadMember): Promise<Proposal> {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(pr.auth, "base64");
  const signed = await signAuthEntryWithSigners(entry, [passkeySigner(me)], {
    networkPassphrase: TESTNET.passphrase,
    authDigestScheme: SCHEME,
    contextRuleIds: pr.contextRuleIds,
    expiration: pr.expiration,
  });
  return social.game<Proposal>("POST", `/squads/${squad.id}/proposals/${pr.id}`, { auth: signed.toXDR("base64") });
}

