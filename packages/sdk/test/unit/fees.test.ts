import { describe, expect, it } from "vitest";
import { Account, Address, FeeBumpTransaction, Keypair, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { FEE_LIMIT, FEE_MARGIN, INCLUSION_FEE, KEEPER_CAP, RELAY_CAP, TESTNET, fitted, networkFee, pay, payWith, rentWentUp, sendTwice, withMargin } from "../../src/index.js";

const ROOM = FEE_LIMIT - INCLUSION_FEE;
const payer = Keypair.random();
const call = () =>
  new TransactionBuilder(new Account(payer.publicKey(), "7"), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(TESTNET.xlm).toScAddress(), functionName: "name", args: [] })),
        auth: [],
      }),
    )
    .setTimeout(60)
    .build();
/** What the RPC says a call costs, in its own wire format. */
const quote = (fee: bigint) =>
  rpc.parseRawSimulation({
    id: "1", latestLedger: 1, events: [], minResourceFee: String(fee),
    transactionData: new SorobanDataBuilder().setResourceFee(fee).build().toXDR("base64"),
    results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXDR("base64") }],
  } as rpc.Api.RawSimulateTransactionResponse) as rpc.Api.SimulateTransactionSuccessResponse;
const resourceFee = (tx: Transaction) => {
  const env = tx.toEnvelope();
  if (env.type !== "envelopeTypeTx" || env.value.tx.ext.type !== "sorobanData") throw new Error("not a contract call");
  return env.value.tx.ext.value.resourceFee;
};
const signedByPayer = (tx: Transaction | FeeBumpTransaction) => tx.signatures.length === 1 && payer.verify(tx.hash(), tx.signatures[0].signature.toBytes());

/** A ledger's answer to one contract call, from its result code, in the network's own encoding. */
const answer = (code: number) => {
  const b = Buffer.alloc(32);
  b.writeBigInt64BE(123n, 0);
  [-1, 1, 0, 24, code, 0].forEach((v, i) => b.writeInt32BE(v, 8 + i * 4));
  return { status: rpc.Api.GetTransactionStatus.FAILED, resultXdr: xdr.TransactionResult.fromXDR(b.toString("base64"), "base64") } as rpc.Api.GetTransactionResponse;
};
/** The same answer when the call went out inside a fee bump. */
const bumped = (code: number) => {
  const b = Buffer.alloc(80);
  b.writeBigInt64BE(456n, 0);
  b.writeInt32BE(-13, 8);
  [-1, 1, 0, 24, code, 0, 0].forEach((v, i) => b.writeInt32BE(v, 52 + i * 4));
  return { status: rpc.Api.GetTransactionStatus.FAILED, resultXdr: xdr.TransactionResult.fromXDR(b.toString("base64"), "base64") } as rpc.Api.GetTransactionResponse;
};
const TRAPPED = answer(-2);
const RENT = answer(-5);

describe("fees", () => {
  it("adds a quarter and a flat 5 XLM, so even a tiny call survives a jump in rent", () => {
    expect(withMargin(0n)).toBe(FEE_MARGIN);
    expect(withMargin(100_000_000n)).toBe(125_000_000n + FEE_MARGIN);
  });

  it("sends the dearest call that fits as a normal transaction", () => {
    const tx = payWith(payer, call(), quote(ROOM), Number(ROOM)) as Transaction;
    expect(tx).toBeInstanceOf(Transaction);
    expect(BigInt(tx.fee)).toBe(FEE_LIMIT);
    expect(resourceFee(tx)).toBe(ROOM);
    expect(signedByPayer(tx)).toBe(true);
  });

  it("puts a call one stroop dearer inside a fee bump that pays for all of it", () => {
    const tx = payWith(payer, call(), quote(ROOM + 1n), Number(ROOM + 1n)) as FeeBumpTransaction;
    expect(tx).toBeInstanceOf(FeeBumpTransaction);
    expect(BigInt(tx.fee)).toBe(ROOM + 1n + INCLUSION_FEE);
    expect(tx.innerTransaction.fee).toBe("0");
    expect(resourceFee(tx.innerTransaction)).toBe(ROOM + 1n);
    expect(tx.innerTransaction.sequence).toBe("8");
    expect(signedByPayer(tx) && signedByPayer(tx.innerTransaction)).toBe(true);
  });

  it("stops at its own cap: the spare fee never passes it, and a dearer call is refused", () => {
    expect(withMargin(4_000_000_000n)).toBe(ROOM);
    expect(withMargin(RELAY_CAP, RELAY_CAP)).toBe(RELAY_CAP);
    expect(withMargin(ROOM + 1n, RELAY_CAP)).toBeGreaterThan(ROOM);
    expect(() => withMargin(RELAY_CAP + 1n, RELAY_CAP)).toThrow(/needs 600\.00 XLM in network fees, and Agon pays 600 at most for one call\. Nothing was sent/);
    expect(() => withMargin(KEEPER_CAP + 1n, KEEPER_CAP)).toThrow(/Agon pays 1900 at most/);
  });

  it("refuses a call over the cap before it talks to the network", async () => {
    const nobody = new rpc.Server("http://127.0.0.1:9", { allowHttp: true }); // nothing listens there, so any request would fail differently
    await expect(pay(nobody, payer, call(), quote(RELAY_CAP + 1n), RELAY_CAP)).rejects.toMatchObject({ name_: "FeeTooHigh" });
  });

  it("still builds and prices a call that no normal transaction can carry", () => {
    const dear = 5_000_000_000n;
    expect(() => rpc.assembleTransaction(call(), quote(dear)).build()).toThrow(/exceeds the maximum uint32/);
    const simulation = fitted(quote(dear));
    expect(BigInt(rpc.assembleTransaction(call(), simulation).build().fee)).toBe(FEE_LIMIT);
    expect(networkFee({ simulation })).toBe(dear);
  });

  it("knows a rent failure from every other failure", () => {
    expect(rentWentUp(RENT)).toBe(true);
    expect(rentWentUp(TRAPPED)).toBe(false);
    expect(rentWentUp(bumped(-5))).toBe(true);
    expect(rentWentUp(bumped(-2))).toBe(false);
    expect(rentWentUp(undefined)).toBe(false);
  });

  it("sends once more after a rent failure, once only, and never after another failure", async () => {
    const run = async (answers: rpc.Api.GetTransactionResponse[]) => {
      let n = 0;
      const last = await sendTwice(async () => ({ res: answers[n++] }));
      return { n, last: last.res };
    };
    expect(await run([RENT, TRAPPED])).toEqual({ n: 2, last: TRAPPED });
    expect(await run([RENT, RENT, RENT])).toMatchObject({ n: 2 });
    expect(await run([TRAPPED, RENT])).toMatchObject({ n: 1 });
  });
});
