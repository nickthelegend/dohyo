/**
 * Squads live in the Squads contract: members, invites, record, and the 2-of-3 vault it deploys on the third
 * join. This file reads them, makes invite links, and collects signatures.
 *
 * Signing: each tap signs the vault's auth entry with one key. Partial signatures meet in the server inbox;
 * at two of three the relay submits and the OZ threshold policy checks them
 * on chain. smart-account-kit's signAuthEntryWithSigners does the digest and
 * the merge; this file supplies a WebAuthn signer for it.
 */
import { hhmm } from "./hooks";
import { nameFor } from "./names";
import { p256 } from "@noble/curves/nist.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Account, Address, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, createWebAuthnSigner, signerToScVal, signAuthEntryWithSigners, type AuthDigestSigner, type SmartAccountKit } from "smart-account-kit";
import { JOIN_LEAD, REHEARSAL_SQUADS, TESTNET, accountDigest, accountSignatures, credentialAddress, hostCall, inviteMessage, joinSecondKey, secondKeySeat, signedDigest, patient, server, squadBot, vaultCall, type Followed, type SquadOnChain, type Tx } from "@dohyo/sdk";
import v1 from "../../../../deployments/squads-v1.json";
import { agon } from "./arena";
import { houseName } from "./demo";
import { botsAmong } from "./register";
import { api, SERVER } from "./server";
import { MISSING_SECOND, prepareSecond, storedSecond } from "./second-key";
import { social } from "./social-client";

export interface SquadMember {
  address: string;
  name: string;
  /** Empty for a seat held by a plain ed25519 key, which is how the house bots sign. */
  credentialId: string;
  publicKey: string;
  /** A plain vault key can be listed under another seat address. */
  keyAddress?: string;
}
export interface Squad {
  /** The Squads contract's number for it. */
  id: string;
  name: string;
  founder: string;
  /** Empty until the third member joins. */
  vault: string;
  members: SquadMember[];
  secondKey?: string;
  registerUnavailable?: boolean;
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
  deadline?: number;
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
    secondKey: secondKeySeat(s)?.address,
    vault: s.vault ?? "",
    createdAt: Number(s.created_at) * 1000,
    deployTx: v1.squads.find((x) => x.vault === s.vault)?.deployTx,
    members: s.members.map((m) => {
      const key = new Uint8Array(m.key);
      const joined = m.name.replace(/ \(house bot\)$/, "");
      return {
        address: m.address,
        keyAddress: key.length === 32 ? StrKey.encodeEd25519PublicKey(Buffer.from(key)) : undefined,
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

export const houseSeats = (s: Squad) => s.members.filter((m) => houseName(m.address) || houseName(m.keyAddress)).length;
export const canFightAs = (s: Squad) => !!s.vault && !s.registerUnavailable && houseSeats(s) < 2;

/** Keep the roster readable during an outage, but wait for the register before offering bot or fight actions. */
async function checked(squads: Squad[]) {
  const addresses = (s: Squad) => s.members.flatMap((m) => m.keyAddress ? [m.address, m.keyAddress] : [m.address]);
  try {
    await botsAmong([...new Set(squads.flatMap(addresses))]);
  } catch {
    for (const s of squads) s.registerUnavailable = addresses(s).some((a) => a.startsWith("G") && !houseName(a));
  }
  for (const s of squads) {
    if (s.secondKey && (houseName(s.secondKey) || houseSeats(s) !== 1)) s.secondKey = undefined;
  }
  return squads;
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
  return checked(out.filter((s) => !REHEARSAL_SQUADS.has(String(s.id))).map(fromChain));
}

/** A squad by its number, or by an old v1 link, which leads to the same vault. */
export async function loadSquad(id: string): Promise<Squad> {
  const vault = v1.squads.find((x) => x.id === id)?.vault;
  const n = vault ? await agon.squads.ofVault(vault) : /^\d{1,9}$/.test(id) ? BigInt(id) : undefined;
  if (n === undefined) throw new Error(`There is no squad "${id}".`);
  return (await checked([fromChain(await agon.squads.get(n))]))[0];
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

/** Give just the assigned bot a pass, even when two seats are open. */
export async function fillWithHouse(s: Squad, invite: string, bots: { address: string }[]) {
  if (s.vault || s.registerUnavailable || houseSeats(s)) throw new Error("Invite a friend to this seat.");
  const id = BigInt(s.id);
  const bot = squadBot(id, bots);
  const pass = ed25519.sign(inviteMessage(id, bot.address), seedOf(invite));
  return api.fillSquad(id, { [bot.address]: hex(pass) });
}

export function canPlayAlone(s: Squad, who?: string | null) {
  return !s.vault && !s.registerUnavailable && who === s.founder && !!s.members[0]?.credentialId &&
    s.members.length === 2 && houseSeats(s) === 1;
}

export async function playAlone(s: Squad, who: string, invite: string) {
  if (!canPlayAlone(s, who)) throw new Error("Seat one house bot first.");
  const id = BigInt(s.id);
  const key = await prepareSecond(s.id);
  const pass = ed25519.sign(inviteMessage(id, key.publicKey()), seedOf(invite));
  await joinSecondKey(`${SERVER}/relay`, id, s.members[0].name, key, pass);
}

/** Simulate the full balance to this seat and sign that exact call. */
export async function payOut(s: Squad, me: SquadMember, balance: bigint) {
  const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeContractFunction({
      contract: TESTNET.xlm, function: "transfer",
      args: [new Address(s.vault).toScVal(), new Address(me.address).toScVal(), nativeToScVal(balance, { type: "i128" })],
    }))
    .setTimeout(60).build();
  const sim = await patient(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error("Couldn't prepare the payout. Refresh the vault.");
  const { func, auth } = hostCall(rpc.assembleTransaction(tx, sim).build());
  const pr = await social.game<Proposal>("POST", `/squads/${s.id}/proposals`, { func, auth: auth[0] });
  const root = (a: string) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64").rootInvocation.toXDR("base64");
  if (pr.func !== func || root(pr.auth) !== root(auth[0]) || pr.createdBy !== me.address) throw new Error("The vote doesn't match your payout.");
  return cosign(s, pr, me);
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
  const now = await latest(squad, pr);
  // Sent, or signed by this member on another screen: there is nothing to sign, and the page shows what the vote is now.
  return now.status === "submitted" || now.signers.includes(me.address) ? now : signVote(squad, now, passkeySigner(me));
}

const entryOf = (v: Proposal) => xdr.SorobanAuthorizationEntry.fromXDR(v.auth, "base64");
/**
 * The vote as the server has it now. A page asks every few seconds, so another member may have signed since, and a press
 * has to count all the same. What a key signs covers everything but the other signatures: while that is the same, this is
 * the vote the member was shown.
 */
async function latest(squad: Squad, pr: Proposal): Promise<Proposal> {
  const now = timely(await api.get<Proposal>(`/squads/${squad.id}/proposals/${pr.id}`), Date.now() / 1000);
  if (now.status === "failed") throw Error("Vote closed. Propose it again.");
  const signs = (v: Proposal) => hex(accountDigest(entryOf(v), v.expiration, v.contextRuleIds));
  if (now.func !== pr.func || signs(now) !== signs(pr)) throw Error("The vote changed. Reload the page.");
  return now;
}

export function voteWords(v: { summary: string; deadline?: number }) {
  // Server summaries are shared across time zones. Only replace the generated suffix
  // when the verified call supplied its date (also handles daylight saving).
  return v.deadline ? v.summary.replace(/, bell at \d\d:\d\d UTC$/, `, bell at ${hhmm(v.deadline + JOIN_LEAD)}`) : v.summary;
}

/** A page can stay open across the cutoff between inbox polls. */
export function timely(v: Proposal, now: number): Proposal {
  return v.status === "collecting" && v.deadline !== undefined && now >= v.deadline
    ? { ...v, status: "failed", error: "Vote expired" } : v;
}

export const needsSecond = (s: Squad, pr: Pick<Proposal, "status" | "signers">, who?: string | null) =>
  !!s.secondKey && s.founder === who && pr.status === "collecting" && pr.signers.length === 1 && pr.signers[0] === who;

/** A separate, explicit tap. Verify the founder signed this exact entry before using the stored key. */
export async function cosignSecond(s: Squad, shown: Proposal, who: string): Promise<Proposal> {
  const pr = await latest(s, shown);
  if (pr.status === "submitted") return pr;
  const founder = s.members.find((m) => m.address === who && m.credentialId);
  if (!founder || !needsSecond(s, pr, who) || !canFightAs(s) || pr.squad !== s.id) throw new Error("Sign with your passkey first.");
  const entry = entryOf(pr);
  const c = entry.credentials;
  const parts = c.type === "sorobanCredentialsAddress" ? c.address : c.type === "sorobanCredentialsAddressV2" ? c.addressV2 : null;
  const signer = signerToScVal(passkeySigner(founder).signer);
  const signature = parts && accountSignatures(parts.signature).get(signer.toXDR("base64"));
  if (credentialAddress(entry) !== s.vault || !signature || !signedDigest(signer, accountDigest(entry, pr.expiration, pr.contextRuleIds), signature)) {
    throw new Error("Your passkey signature doesn't match this vote.");
  }
  const key = storedSecond(s.id, s.secondKey!);
  if (!key) throw new Error(MISSING_SECOND);
  return signVote(s, pr, new Ed25519Signer(key as never, TESTNET.oz.ed25519Verifier));
}

async function signVote(squad: Squad, pr: Proposal, signer: AuthDigestSigner): Promise<Proposal> {
  const signed = await signAuthEntryWithSigners(entryOf(pr), [signer], {
    networkPassphrase: TESTNET.passphrase,
    authDigestScheme: SCHEME,
    contextRuleIds: pr.contextRuleIds,
    expiration: pr.expiration,
  });
  return social.game<Proposal>("POST", `/squads/${squad.id}/proposals/${pr.id}`, { auth: signed.toXDR("base64") });
}

