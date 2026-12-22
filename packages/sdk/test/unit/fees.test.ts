import { describe, expect, it } from "vitest";
import { Account, Address, FeeBumpTransaction, Keypair, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { EACH, FEE_LIMIT, INCLUSION_FEE, SPARE, TESTNET, WALLET_LIMIT, fitted, growth, networkFee, pay, payWith, plan, rentWentUp, sendTwice, withMargin } from "../../src/index.js";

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

  // No network here: a ledger with one account and prices we set, those of Dec 22, when a new KB cost 190 XLM.
  describe("on a day when storage is dear", () => {
    const KB = 1.7; // what opening a clash stores
    const xlm = (n: number) => BigInt(Math.round(n * 1e7));
    /** Turns a call away when it offers less than today's price, as the network does. `prices` is per KB, one a transaction. */
    class Ledger {
      offers: bigint[] = [];
      wrapped: boolean[] = [];
      private results = new Map<string, unknown>();
      private n = 0;
      constructor(readonly quoted: number[], readonly prices: number[], readonly balance = xlm(9_999)) {}
      make = async () => ({ tx: call(), sim: quote(xlm(this.quoted[Math.min(this.n, this.quoted.length - 1)] * KB)) });
      getAccountEntry = async () => ({ balance: this.balance, numSubEntries: 0, ext: { type: "v0" } });
      sendTransaction = async (tx: Transaction | FeeBumpTransaction) => {
        const cost = xlm(this.prices[this.n++] * KB);
        const offer = resourceFee("innerTransaction" in tx ? tx.innerTransaction : tx);
        this.offers.push(offer);
        this.wrapped.push("innerTransaction" in tx);
        this.results.set(Buffer.from(tx.hash()).toString("hex"), offer < cost ? RENT : { status: rpc.Api.GetTransactionStatus.SUCCESS, resultXdr: { feeCharged: cost } });
        return { status: "PENDING" };
      };
      getTransaction = async (hash: string) => this.results.get(hash) ?? { status: rpc.Api.GetTransactionStatus.NOT_FOUND };
      pay = (onCharged?: (fee: bigint) => void) => pay(this as unknown as rpc.Server, payer, this.make, { onCharged });
    }

    it("lands the first time when the price goes up by less than the spare fee", async () => {
      const day = new Ledger([190], [190 * 1.049]);
      expect(await day.pay()).toMatchObject({ got: { status: "SUCCESS" }, resent: false });
      expect(day.offers).toEqual([withMargin(xlm(190 * KB))]);
    });

    it("is quoted again and sent once more, with the growth on top, when the price goes up by more", async () => {
      const day = new Ledger([190, 230], [220, 260]);
      const charged: bigint[] = [];
      expect(await day.pay((fee) => charged.push(fee))).toMatchObject({ got: { status: "SUCCESS" }, resent: true });
      const [first, second] = [xlm(190 * KB), xlm(230 * KB)];
      expect(day.offers).toEqual([withMargin(first), withMargin(second, second - first)]);
      expect(day.wrapped).toEqual([false, true]); // the second offer is over the 429 XLM a normal transaction can carry
      expect(charged).toHaveLength(2);
      expect(charged[1]).toBe(xlm(260 * KB));
    });

    it("gives up after the second time, and never sends a third", async () => {
      const day = new Ledger([190, 230], [220, 400, 1]);
      expect(await day.pay()).toMatchObject({ got: { status: "FAILED" }, resent: true });
      expect(day.offers).toHaveLength(2);
    });

    it("sends nothing at all when even five wallets couldn't pay", async () => {
      const day = new Ledger([40_000], [40_000]);
      await expect(day.pay()).rejects.toThrow("Testnet storage is too dear right now: this needs 68,000 XLM in network fees. Nothing was sent.");
      expect(day.offers).toEqual([]);
    });
  });
});
