/**
 * Network fees. Most of what a contract call costs is rent for the storage it writes, and testnet reprices rent
 * every few minutes. The price that counts is the one when the transaction lands, not the one it was simulated at,
 * so every call carries a little spare fee. The network hands back whatever it doesn't use.
 *
 * There is no fixed cap for a price rise to trip. A call that needs more than a normal transaction can offer goes
 * inside a fee bump (fee-bump.ts), and one that needs more than its account holds gets more free test XLM first
 * (top-up.ts), at most four times. What an account can hold after that is the limit.
 */
import { rpc, type Keypair, type Transaction } from "@stellar/stellar-sdk";
import { AgonError } from "./errors.js";
import { payWith, sendOnce, spendable } from "./fee-bump.js";
import { EACH, MOST, topUp } from "./top-up.js";

/** A normal transaction's whole fee is a 32-bit number of stroops: about 429.5 XLM. */
export const FEE_LIMIT = 4_294_967_295n;
/** The bid for a place in the ledger, on top of the resource fee. */
export const INCLUSION_FEE = 100_000n;
/** The most resource fee a normal transaction has room for. */
const ROOM = FEE_LIMIT - INCLUSION_FEE;
/** What one wallet can ever spend: friendbot's first 10,000 XLM and four top-ups. Also the most a call may ask for. */
export const WALLET_LIMIT = EACH * BigInt(MOST + 1);

const xlm = (stroops: bigint) => Math.ceil(Number(stroops) / 1e7).toLocaleString("en-US");

/**
 * The least spare fee, 0.1 XLM. The game's contracts extend their storage on every call. In the ledger somebody else just
 * did that there is nothing left to extend, so simulation quotes nothing for it; one ledger later the same call costs
 * about 0.03 XLM more. On a call that costs 0.4 XLM, 5% is less than that.
 */
export const SPARE = 1_000_000n;
/**
 * The resource fee to sign for: what simulation asked, and 5% or SPARE more, whichever is more. A second try also adds
 * what the price `grew` by since the first.
 */
export const withMargin = (resourceFee: bigint, grew = 0n) => resourceFee + (resourceFee / 20n > SPARE ? resourceFee / 20n : SPARE) + grew;
/** How much more a call asks for than the one before it did, if there was one. */
export const growth = (asked: bigint, before?: bigint) => (before !== undefined && asked > before ? asked - before : 0n);

/** How a too-dear error starts, so the app can offer a past fight instead. */
export const TOO_DEAR = "Testnet storage is too dear right now";
export const tooDear = (resourceFee: bigint) => new AgonError(`${TOO_DEAR}: this needs ${xlm(resourceFee)} XLM in network fees. Nothing was sent.`, undefined, "FeeTooHigh");

/**
 * How to pay for a call that asks for `asked` stroops from an account that can spend `have`: the fee to sign for, and
 * how many top-ups come first. Only as many as it needs; the spare fee gives way before the call does.
 */
export function plan(asked: bigint, have: bigint, maxTopUps = MOST, grew = 0n): { fee: bigint; topUps: number } {
  const want = withMargin(asked, grew) + INCLUSION_FEE;
  const short = want > have ? want - have : 0n;
  const topUps = Math.min(maxTopUps, Number((short + EACH - 1n) / EACH));
  const can = have + BigInt(topUps) * EACH;
  if (asked + INCLUSION_FEE > can) throw tooDear(asked);
  return { fee: (want < can ? want : can) - INCLUSION_FEE, topUps };
}

/**
 * The SDK refuses to build a call that asks for more than a normal transaction can offer, even one that is only going
 * to be read or sent to the relay. After this such a call builds with what fits; `networkFee` still has the price.
 */
export function roomy(server: rpc.Server): void {
  const simulate = server.simulateTransaction;
  server.simulateTransaction = async function (this: rpc.Server, ...args) {
    return fitted(await simulate.apply(this, args));
  };
}
export function fitted<R extends rpc.Api.SimulateTransactionResponse>(sim: R): R {
  if (rpc.Api.isSimulationSuccess(sim) && BigInt(sim.minResourceFee) > ROOM) sim.transactionData.setResourceFee(ROOM);
  return sim;
}

export interface Priced {
  tx: Transaction;
  sim: rpc.Api.SimulateTransactionSuccessResponse;
}
export interface PayOptions {
  maxTopUps?: number;
  /** Told when the account needs more test XLM, and again when it has it. */
  onTopUp?: (busy: boolean) => void;
  /** Told what the ledger took, for each transaction that reached it, the failed one included. */
  onCharged?: (fee: bigint) => void;
}
/** Builds and simulates a call. On the second try it gets what the first one asked for. */
export type Make = (before?: bigint) => Promise<Priced>;

/**
 * Pays for a call: tops the payer up if it has to, then signs with the spare fee, in a fee bump if a normal transaction
 * has no room for it. `make` runs again after a top-up, because by then the price may have moved and the first one may
 * have run out of time. If the ledger turns the call away because its price went up, it is simulated again and sent once
 * more with that growth on top. `resent` says so: then nobody else should try again.
 */
export function pay(server: rpc.Server, payer: Keypair, make: Make, { maxTopUps, onTopUp, onCharged }: PayOptions = {}) {
  const who = payer.publicKey();
  return sendTwice(async (before) => {
    const price = async (tops?: number) => {
      const { tx, sim } = await make(before);
      const asked = BigInt(sim.minResourceFee);
      return { tx, sim, asked, ...plan(asked, await spendable(server, who), tops, growth(asked, before)) };
    };
    let p = await price(maxTopUps);
    if (p.topUps) {
      onTopUp?.(true);
      try {
        // Counted per call: the relay and the keeper pay for everyone, so theirs can't be four for ever.
        await topUp(server, who, BigInt(p.topUps) * EACH, { used: 0 });
      } finally {
        onTopUp?.(false);
      }
      p = await price(0);
    }
    const { hash, got } = await sendOnce(server, payWith(payer, p.tx, p.sim, Number(p.fee)));
    onCharged?.(got.resultXdr.feeCharged);
    return { hash, got, asked: p.asked };
  });
}

/** What the network asks for a simulated call, in stroops, before any margin. */
export function networkFee(tx: { simulation?: rpc.Api.SimulateTransactionResponse }): bigint {
  return tx.simulation && rpc.Api.isSimulationSuccess(tx.simulation) ? BigInt(tx.simulation.minResourceFee) : 0n;
}

/** True when the ledger turned a call away because rent went up past the fee it carried. Nothing else counts. */
export function rentWentUp(res: rpc.Api.GetTransactionResponse | undefined): boolean {
  if (res?.status !== rpc.Api.GetTransactionStatus.FAILED) return false;
  const outer = res.resultXdr.result;
  const r = outer.type === "txFeeBumpInnerFailed" ? outer.innerResultPair.result.result : outer;
  if (r.type !== "txFailed") return false;
  return r.results.some((o) => o.type === "opInner" && o.tr.type === "invokeHostFunction" && o.tr.invokeHostFunctionResult.type === "invokeHostFunctionInsufficientRefundableFee");
}

/** Sends, and sends exactly once more if the only thing wrong was the rent. `send` must simulate again each time. */
export async function sendTwice<T extends { got: rpc.Api.GetTransactionResponse; asked: bigint }>(send: (before?: bigint) => Promise<T>): Promise<T & { resent: boolean }> {
  const first = await send();
  return rentWentUp(first.got) ? { ...(await send(first.asked)), resent: true } : { ...first, resent: false };
}
