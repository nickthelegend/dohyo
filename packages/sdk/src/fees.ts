/**
 * Network fees. Most of what a contract call costs is rent for the storage it writes, and testnet reprices rent
 * every few minutes. The price that counts is the one when the transaction lands, not the one it was simulated at,
 * so every call carries spare refundable fee. The network hands back whatever it doesn't use.
 *
 * A call that needs more than a normal transaction can offer goes inside a fee bump (fee-bump.ts). The network sets no
 * limit there, so Agon sets its own: RELAY_CAP and KEEPER_CAP.
 */
import { rpc, type Keypair, type Transaction } from "@stellar/stellar-sdk";
import { AgonError } from "./errors.js";
import { payWith, sendOnce, spendable } from "./fee-bump.js";

/** A normal transaction's whole fee is a 32-bit number of stroops: about 429.5 XLM. */
export const FEE_LIMIT = 4_294_967_295n;
/** The bid for a place in the ledger, on top of the resource fee. */
export const INCLUSION_FEE = 100_000n;
/** Spare refundable fee on every call, however small: 5 XLM. */
export const FEE_MARGIN = 50_000_000n;
/** The most resource fee a normal transaction has room for. */
const ROOM = FEE_LIMIT - INCLUSION_FEE;
/** The most the relay pays for one call of a player's: 600 XLM. The dearest, hosting a 16-seat royale, asked about 160 on Dec 22 2026, at 55 XLM per KB for 30 days. */
export const RELAY_CAP = 6_000_000_000n;
/** The most the keeper pays for one call: 1,900 XLM, under the 2,000 it keeps ready. Scoring a royale of 16 new players would have asked about 1,400 that day. */
export const KEEPER_CAP = 19_000_000_000n;

const xlm = (stroops: bigint) => (Number(stroops) / 1e7).toFixed(2);

/** The resource fee to sign for: what simulation asked, a quarter more, and the flat margin, up to `cap`. */
export function withMargin(resourceFee: bigint, cap = ROOM): bigint {
  if (resourceFee > cap) throw new AgonError(tooDear(resourceFee, cap), undefined, "FeeTooHigh");
  const padded = resourceFee + resourceFee / 4n + FEE_MARGIN;
  return padded < cap ? padded : cap;
}

export const tooDear = (resourceFee: bigint, cap: bigint) =>
  `Stellar testnet's storage price is too high right now: this needs ${xlm(resourceFee)} XLM in network fees, and Agon pays ${Math.floor(Number(cap) / 1e7)} at most for one call. Nothing was sent. Try again later.`;

/**
 * The SDK refuses to build a call that asks for more than a normal transaction can offer, even one that is only going
 * to be read or sent to the relay. On this server such a call builds with what fits; `networkFee` still has the price.
 */
export function roomy<S extends rpc.Server>(server: S): S {
  const simulate = server.simulateTransaction.bind(server);
  server.simulateTransaction = async (...args) => fitted(await simulate(...args));
  return server;
}
export function fitted<R extends rpc.Api.SimulateTransactionResponse>(sim: R): R {
  if (rpc.Api.isSimulationSuccess(sim) && BigInt(sim.minResourceFee) > ROOM) sim.transactionData.setResourceFee(ROOM);
  return sim;
}

/** Signs a simulated call with the spare fee, in a fee bump if a normal transaction has no room for it, and sends it once. */
export async function pay(server: rpc.Server, payer: Keypair, tx: Transaction, sim: rpc.Api.SimulateTransactionSuccessResponse, cap?: bigint) {
  const fee = withMargin(BigInt(sim.minResourceFee), cap);
  const have = await spendable(server, payer.publicKey());
  if (have < fee + INCLUSION_FEE) throw new AgonError(`This needs ${xlm(fee)} XLM set aside for network fees, and the account that pays them has ${xlm(have)}. Nothing was sent.`, undefined, "FeePayerShort");
  return sendOnce(server, payWith(payer, tx, sim, Number(fee)));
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
export async function sendTwice<T extends { res?: rpc.Api.GetTransactionResponse }>(send: () => Promise<T>): Promise<T> {
  const first = await send();
  return rentWentUp(first.res) ? send() : first;
}
