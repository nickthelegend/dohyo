/**
 * Network fees. Most of what a contract call costs is rent for the storage it writes, and testnet reprices rent
 * every few minutes. The price that counts is the one when the transaction lands, not the one it was simulated at,
 * so every call carries spare refundable fee. The network hands back whatever it doesn't use.
 */
import { SorobanDataBuilder, TransactionBuilder, rpc, type Transaction, type xdr } from "@stellar/stellar-sdk";
import { AgonError } from "./errors.js";

/** A transaction's whole fee is a 32-bit number of stroops: about 429.5 XLM. */
export const FEE_LIMIT = 4_294_967_295n;
/** The bid for a place in the ledger, on top of the resource fee. */
export const INCLUSION_FEE = 100_000n;
/** Spare refundable fee on every call, however small: 5 XLM. */
export const FEE_MARGIN = 50_000_000n;

const xlm = (stroops: bigint) => (Number(stroops) / 1e7).toFixed(2);

/** The resource fee to sign for: what simulation asked, a quarter more, and the flat margin, up to the limit. */
export function withMargin(resourceFee: bigint): bigint {
  const room = FEE_LIMIT - INCLUSION_FEE;
  if (resourceFee > room) throw new AgonError(tooDear(resourceFee), undefined, "FeeTooHigh");
  const padded = resourceFee + resourceFee / 4n + FEE_MARGIN;
  return padded < room ? padded : room;
}

export const tooDear = (resourceFee: bigint) =>
  `Stellar testnet's storage price is too high right now: this needs ${xlm(resourceFee)} XLM in network fees, and one transaction can pay 429 at most. Nothing was sent. Try again later.`;

const sorobanData = (tx: Transaction): xdr.SorobanTransactionData | undefined => {
  const e = tx.toEnvelope();
  return e.type === "envelopeTypeTx" && e.value.tx.ext.type === "sorobanData" ? e.value.tx.ext.value : undefined;
};

/** What the network asks for a simulated call, in stroops, before any margin. */
export function networkFee(tx: Transaction | undefined): bigint {
  const data = tx && sorobanData(tx);
  return data ? BigInt(data.resourceFee) : 0n;
}

/** The same transaction, unsigned, with the margin added. */
export function padFee(tx: Transaction): Transaction {
  const data = sorobanData(tx);
  if (!data) return tx;
  const padded = new SorobanDataBuilder(data).setResourceFee(withMargin(BigInt(data.resourceFee))).build();
  return TransactionBuilder.cloneFrom(tx, { fee: INCLUSION_FEE.toString(), sorobanData: padded }).build();
}

/** True when the ledger turned a call away because rent went up past the fee it carried. Nothing else counts. */
export function rentWentUp(res: rpc.Api.GetTransactionResponse | undefined): boolean {
  if (res?.status !== rpc.Api.GetTransactionStatus.FAILED) return false;
  const r = res.resultXdr.result;
  if (r.type !== "txFailed") return false;
  return r.results.some((o) => o.type === "opInner" && o.tr.type === "invokeHostFunction" && o.tr.invokeHostFunctionResult.type === "invokeHostFunctionInsufficientRefundableFee");
}

/** Sends, and sends exactly once more if the only thing wrong was the rent. `send` must simulate again each time. */
export async function sendTwice<T extends { res?: rpc.Api.GetTransactionResponse }>(send: () => Promise<T>): Promise<T> {
  const first = await send();
  return rentWentUp(first.res) ? send() : first;
}
