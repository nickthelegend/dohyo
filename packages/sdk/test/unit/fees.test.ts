import { describe, expect, it } from "vitest";
import { Account, Address, FeeBumpTransaction, Keypair, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { EACH, FEE_LIMIT, INCLUSION_FEE, SPARE, TESTNET, WALLET_LIMIT, fitted, growth, networkFee, payWith, plan, rentWentUp, sendTwice, withMargin } from "../../src/index.js";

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
  it("signs for 5% more than the network asked, and never less than 0.1 XLM more", () => {
    expect(withMargin(100_000_000n)).toBe(105_000_000n);
    expect(withMargin(20_000_000n)).toBe(21_000_000n);
    expect(withMargin(4_000_000n)).toBe(5_000_000n);
    expect(withMargin(0n)).toBe(SPARE);
  });

  it("covers a call quoted at 0.005 XLM that costs 0.035 one ledger later, which 5% alone does not", () => {
    const [quoted, charged] = [50_000n, 350_000n];
    expect(quoted + quoted / 20n).toBeLessThan(charged);
    expect(plan(quoted, EACH).fee).toBeGreaterThan(charged);
  });

  it("puts the growth it measured on top the second time", () => {
    expect(growth(700n, 400n)).toBe(300n);
    expect(growth(400n, 700n)).toBe(0n);
    expect(growth(700n)).toBe(0n);
    const [before, now] = [1_000_000_000n, 1_500_000_000n];
    expect(plan(now, EACH, 4, growth(now, before)).fee).toBe(1_500_000_000n + 75_000_000n + 500_000_000n);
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

  it("tops an account up only when the call and its spare fee don't fit, and only as often as they need", () => {
    const xlm = (n: number) => BigInt(n) * 10_000_000n;
    expect(plan(xlm(100), xlm(9_999))).toEqual({ fee: withMargin(xlm(100)), topUps: 0 });
    expect(plan(xlm(100), xlm(106)).topUps).toBe(0);
    expect(plan(xlm(100), xlm(106), 4, xlm(1)).topUps).toBe(1);
    expect(plan(xlm(100), xlm(105)).topUps).toBe(1);
    expect(plan(xlm(9_800), xlm(9_999)).topUps).toBe(1);
    expect(plan(xlm(20_000), xlm(500)).topUps).toBe(3);
  });

  it("has no cap but what a wallet can hold after four top-ups, and says the price when even that is too little", () => {
    expect(plan(WALLET_LIMIT - INCLUSION_FEE, EACH)).toEqual({ fee: WALLET_LIMIT - INCLUSION_FEE, topUps: 4 });
    expect(() => plan(WALLET_LIMIT - INCLUSION_FEE + 1n, EACH)).toThrow("Testnet storage is too dear right now: this needs 49,995 XLM in network fees. Nothing was sent.");
    expect(() => plan(EACH, EACH, 0)).toThrow(/too dear/);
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
      const told: (bigint | undefined)[] = [];
      const { got, resent } = await sendTwice(async (before) => (told.push(before), { got: answers[told.length - 1], asked: BigInt(told.length) }));
      return { told, got, resent };
    };
    expect(await run([RENT, TRAPPED])).toEqual({ told: [undefined, 1n], got: TRAPPED, resent: true });
    expect(await run([RENT, RENT, RENT])).toMatchObject({ told: [undefined, 1n], got: RENT });
    expect(await run([TRAPPED, RENT])).toMatchObject({ told: [undefined], resent: false });
  });
});
