import { describe, expect, it } from "vitest";
import { Account, Address, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { FEE_LIMIT, FEE_MARGIN, INCLUSION_FEE, TESTNET, networkFee, padFee, rentWentUp, sendTwice, withMargin } from "../../src/index.js";

const call = (resourceFee: bigint) =>
  new TransactionBuilder(new Account(Keypair.random().publicKey(), "7"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(TESTNET.xlm).toScAddress(), functionName: "name", args: [] })),
        auth: [],
      }),
    )
    .setTimeout(60)
    .setSorobanData(new SorobanDataBuilder().setResourceFee(resourceFee).build())
    .build();

/** A ledger's answer to one contract call, from its result code, in the network's own encoding. */
const answer = (code: number) => {
  const b = Buffer.alloc(32);
  b.writeBigInt64BE(123n, 0);
  [-1, 1, 0, 24, code, 0].forEach((v, i) => b.writeInt32BE(v, 8 + i * 4));
  return { status: rpc.Api.GetTransactionStatus.FAILED, resultXdr: xdr.TransactionResult.fromXDR(b.toString("base64"), "base64") } as rpc.Api.GetTransactionResponse;
};
const TRAPPED = answer(-2);
const RENT = answer(-5);

describe("fees", () => {
  it("adds a quarter and a flat 5 XLM, so even a tiny call survives a jump in rent", () => {
    expect(withMargin(0n)).toBe(FEE_MARGIN);
    expect(withMargin(100_000_000n)).toBe(125_000_000n + FEE_MARGIN);
  });

  it("never signs for more than a transaction can carry", () => {
    const room = FEE_LIMIT - INCLUSION_FEE;
    expect(withMargin(4_000_000_000n)).toBe(room);
    expect(withMargin(room)).toBe(room);
    expect(BigInt(padFee(call(4_000_000_000n)).fee)).toBe(FEE_LIMIT);
  });

  it("says in plain words when a call can't fit under the limit", () => {
    expect(() => withMargin(5_000_000_000n)).toThrow(/needs 500\.00 XLM in network fees, and one transaction can pay 429 at most\. Nothing was sent/);
  });

  it("reads the simulated cost, and counts the resource fee once in what is signed", () => {
    const tx = call(109_000_000n);
    expect(networkFee(tx)).toBe(109_000_000n);
    expect(BigInt(padFee(tx).fee)).toBe(withMargin(109_000_000n) + INCLUSION_FEE);
  });

  it("knows a rent failure from every other failure", () => {
    expect(rentWentUp(RENT)).toBe(true);
    expect(rentWentUp(TRAPPED)).toBe(false);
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
