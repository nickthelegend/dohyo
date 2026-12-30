/** How far a house bot goes along with one person in a squad that has two or more. */
import { STROOPS } from "./network.js";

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
/** What a bot still stakes today after one person. Zero or less: every fight needs two people. */
export const botLeft = (held: bigint, votes: { followed?: Followed }[], now = Date.now()): bigint => botLimit(held) - botSpent(votes, now);
