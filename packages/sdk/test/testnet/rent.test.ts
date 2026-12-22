/**
 * A call whose price goes up between simulation and the ledger, on testnet. The account is a throwaway. On a day when
 * storage is cheap there is nothing to see here, so both tests skip and say the price. The dear day, at a fixed price, is in
 * test/unit/fees.test.ts.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { Address, Contract, Keypair, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, type xdr } from "@stellar/stellar-sdk";
import { DEPLOYMENT, INCLUSION_FEE, TESTNET, fund, patient, pay, payWith, rentWentUp, sendOnce, server, storagePrice, withMargin } from "../../src/index.js";
import { noteScriptAccount } from "../../../../scripts/lib.js";

const kp = Keypair.random();
const me = kp.publicKey();
const xlm = (stroops: bigint) => Number(stroops) / 1e7;
const cheap = async () => `storage is cheap right now (${(await storagePrice()).toFixed(2)} XLM per KB for 30 days)`;
const amount = (stroops: bigint) => nativeToScVal(stroops, { type: "i128" });

async function quote(op: xdr.Operation) {
  const tx = new TransactionBuilder(await server.getAccount(me), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await patient(() => server.simulateTransaction(tx));
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error((sim as { error?: string }).error);
  return { tx, sim };
}

describe("a price that moves before the call lands", () => {
  beforeAll(async () => (noteScriptAccount(me, "pnpm test:testnet"), void (await fund(server, TESTNET.friendbot, me))), 60_000);

  it("lands on the spare fee eight ledgers after simulation, where 5% alone was turned away", async ({ skip }) => {
    const put = () => new Contract(DEPLOYMENT.rooms).call("deposit", new Address(me).toScVal(), amount(1n)); // into its own room wallet
    const later = async (fee: (asked: bigint) => bigint) => {
      // The call before it has just extended the storage, so the quote has nothing in it for that.
      const last = await pay(server, kp, () => quote(put()));
      const { tx, sim } = await quote(put());
      const asked = BigInt(sim.minResourceFee);
      const signed = payWith(kp, tx, sim, Number(fee(asked)));
      while ((await server.getLatestLedger()).sequence < last.got.ledger + 8) await new Promise((r) => setTimeout(r, 700));
      const { hash, got } = await sendOnce(server, signed);
      console.info(`asked ${xlm(asked)} XLM, offered ${xlm(fee(asked))}: ${got.status} ${hash}`);
      return got;
    };
    const plain = await later((asked) => asked + asked / 20n);
    skip(plain.status === "SUCCESS", `5% was enough: ${await cheap()}`);
    expect(rentWentUp(plain)).toBe(true);
    expect((await later(withMargin)).status).toBe("SUCCESS");
  }, 180_000);

  it("is simulated again and sent once more, with the growth on top, when the first offer is too low", async ({ skip }) => {
    const to = StrKey.encodeContract(Keypair.random().rawPublicKey()); // nobody's address, so its balance is a new entry
    const transfer = Operation.invokeContractFunction({ contract: TESTNET.xlm, function: "transfer", args: [new Address(me).toScVal(), new Address(to).toScVal(), amount(1n)] });
    const whole = BigInt((await quote(transfer)).sim.minResourceFee);
    skip(whole <= withMargin(whole / 2n), `the spare fee is more than the whole call: ${await cheap()}`);
    const asked: bigint[] = [];
    const charged: bigint[] = [];
    const { hash, got, resent } = await pay(
      server,
      kp,
      async (before) => {
        const q = await quote(transfer);
        // Testnet's price can't be moved on demand, so the first quote is halved: to the ledger it is a price that doubled.
        if (before === undefined) q.sim.minResourceFee = String(BigInt(q.sim.minResourceFee) / 2n);
        asked.push(BigInt(q.sim.minResourceFee));
        return q;
      },
      { onCharged: (fee) => charged.push(fee) },
    );
    console.info(`asked ${asked.map(xlm).join(", then ")} XLM; charged ${charged.map(xlm).join(", then ")}: ${hash}`);
    expect(resent).toBe(true);
    expect(got.status).toBe("SUCCESS");
    expect(charged.length).toBe(2);
    expect(charged[1]).toBeLessThanOrEqual(withMargin(asked[1], asked[1] - asked[0]) + INCLUSION_FEE);
  }, 180_000);
});
