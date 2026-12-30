import { StrKey, type Keypair } from "@stellar/stellar-sdk";
import type { SquadOnChain } from "./types.js";
import { Agon } from "./agon.js";
import { server } from "./chain.js";
import { relay, signAuthWithKeypair } from "./relay.js";
import { fund } from "./top-up.js";
import { STROOPS, TESTNET } from "./network.js";

/** Squads limits each name to 32 UTF-8 bytes. Keep the marker intact, even for long names. */
export function secondKeyName(founder: string): string {
  const chars = Array.from(founder);
  const suffix = " (second key)";
  while (new TextEncoder().encode(chars.join("") + suffix).length > 32) chars.pop();
  return chars.join("") + suffix;
}

/** A label for the app's third seat. A name cannot prove ownership. Both signatures must still verify. */
export function secondKeySeat(s: Pick<SquadOnChain, "members" | "founder">) {
  const [founder, , third] = s.members;
  if (founder?.address !== s.founder || founder.key.length <= 65 || third?.key.length !== 32) return;
  if (third.name === secondKeyName(founder.name) && third.address === StrKey.encodeEd25519PublicKey(Buffer.from(third.key))) return third;
}

/** The /house roster is Iwao, Kashi, Sugi. Keep Iwao free to fight. A retry must use the same key. */
export function squadBot<T>(id: bigint, bots: readonly T[]): T {
  const bot = bots[1 + Number(id % 2n)];
  if (!bot) throw new Error("The house bot is unavailable.");
  return bot;
}

/** However little a vault holds, a bot follows one person this far, so that a small squad can play. */
export const BOT_LEAST = 2n * STROOPS;
/** The most a bot stakes after one person's signature, in all its votes of 24 hours together: a tenth of the vault. */
export const botLimit = (held: bigint): bigint => (held / 10n > BOT_LEAST ? held / 10n : BOT_LEAST);

/** Set on a vote once a bot has signed after one person: when, and how much was staked, in stroops. */
export interface Followed {
  at: number;
  stake: string;
}
const DAY = 24 * 3_600_000;
/** What of that is used up today. Every signature a bot gave counts, whether or not its fight came about. */
export const botSpent = (votes: { followed?: Followed }[], now = Date.now()): bigint => votes.reduce((n, v) => (v.followed && now - v.followed.at < DAY ? n + BigInt(v.followed.stake) : n), 0n);
/** What a bot still stakes today after one person. Zero or less: every fight needs two member keys. */
export const botLeft = (held: bigint, votes: { followed?: Followed }[], now = Date.now()): bigint => botLimit(held) - botSpent(votes, now);

/** Join with an independent testnet account. The relay gets the public key and the signed join. */
export async function joinSecondKey(url: string, id: bigint, founder: string, key: Keypair, pass: Uint8Array) {
  const who = key.publicKey();
  const existing = await server.getAccount(who).catch(() => null);
  const funded = existing ? undefined : (await fund(server, TESTNET.friendbot, who)).hash;
  const tx = await new Agon().squads.join({ id, who, name: secondKeyName(founder), key: key.rawPublicKey(), pass });
  const joined = await relay(url, await signAuthWithKeypair(tx, key));
  return { funded, hash: joined.data.hash };
}
