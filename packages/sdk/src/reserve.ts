/**
 * What testnet's storage costs right now, and how many first fights an account's XLM still pays for. The server tops its
 * accounts up from Friendbot, and Friendbot can be down, so it keeps a day of visitors in hand.
 */
import { xdr, type rpc } from "@stellar/stellar-sdk";
import { server } from "./chain.js";
import { STROOPS } from "./network.js";
import { WALLET_LIMIT } from "./fees.js";

const DAY = 17_280; // ledgers

/** XLM for storing a new 1 KB entry for 30 days, from the network's own settings and today's size of its state. */
export async function storagePrice(s: rpc.Server = server): Promise<number> {
  const id = (n: string) => xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: (xdr.ConfigSettingId as unknown as Record<string, xdr.ConfigSettingId>)[n] }));
  const { entries } = await s.getLedgerEntries(id("configSettingContractLedgerCostV0"), id("configSettingStateArchival"), id("configSettingLiveSorobanStateSizeWindow"));
  const of = (k: string) => (entries as unknown as { val: { configSetting?: Record<string, never> } }[]).map((e) => e.val.configSetting?.[k]).find(Boolean) as never;
  const c = of("contractLedgerCost") as Record<string, bigint | number>;
  const a = of("stateArchivalSettings") as Record<string, bigint | number>;
  const w = (of("liveSorobanStateSizeWindow") as bigint[]).map(Number);
  const target = Number(c.sorobanStateTargetSizeBytes);
  const [lo, hi] = [Number(c.rentFee1KbSorobanStateSizeLow), Number(c.rentFee1KbSorobanStateSizeHigh)];
  const size = w.reduce((x, y) => x + y, 0) / w.length;
  const rate = size < target ? Math.max(1000, lo + ((hi - lo) * size) / target) : hi + (Number(c.sorobanStateRentFeeGrowthFactor) * (hi - lo) * (size - target)) / target;
  return (rate * 30 * DAY) / Number(a.persistentRentRateDenominator) / 1e7;
}

/**
 * KB-days of new storage one newcomer's first fight makes each server account pay for: the relay makes the account,
 * hands out test XLM when Friendbot can't, and opens the clash; the keeper settles it and scores it; Talos joins.
 * Measured on real transactions (test/fixtures/steps.json).
 */
export const FIRST_FIGHT = { relay: 6.59 + 6.56 + 42.48, keeper: 9.86 + 49.74, talos: 1.29 } as const;
export type Payer = keyof typeof FIRST_FIGHT;
/** What the house stakes on a first fight, and what a newcomer gets from the relay while Friendbot is down, in XLM. */
export const [STAKE, WELCOME] = [2, 20];
/** The visitors a day the server is ready for with Friendbot down. */
export const VISITORS = 100;

/** Stroops one first fight costs an account at a storage price in XLM. Simulation asks 15% more than is charged, and that has to be there too. */
export const fightCost = (who: Payer, price: number) => BigInt(Math.ceil(((FIRST_FIGHT[who] / 30) * price * 1.15 + { relay: WELCOME, keeper: 0, talos: STAKE }[who] + 0.1) * Number(STROOPS)));
/** First fights the server can still pay for if nobody ever tops it up again. */
export const fightsLeft = (have: Record<Payer, bigint>, price: number) => Math.min(...(Object.keys(have) as Payer[]).map((k) => Number(have[k] / fightCost(k, price))));
/** What an account should hold: a day of visitors, but never more than one wallet and four top-ups. */
export const reserveOf = (who: Payer, price: number) => {
  const want = fightCost(who, price) * BigInt(VISITORS);
  return want < WALLET_LIMIT ? want : WALLET_LIMIT;
};
