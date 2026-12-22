/** A call whose price goes up between simulation and the ledger, on testnet. The account is a throwaway. */
import { beforeAll, describe, expect, it } from "vitest";
import { Address, Contract, Keypair, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, type xdr } from "@stellar/stellar-sdk";
import { Agon, DEPLOYMENT, INCLUSION_FEE, TESTNET, fund, patient, pay, payWith, rentWentUp, sendOnce, server, withMargin } from "../../src/index.js";

const kp = Keypair.random();
const me = kp.publicKey();
const xlm = (stroops: bigint) => Number(stroops) / 1e7;
const amount = (stroops: bigint) => nativeToScVal(stroops, { type: "i128" });

async function quote(op: xdr.Operation) {
  const tx = new TransactionBuilder(await server.getAccount(me), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(120).build();
  const sim = await patient(() => server.simulateTransaction(tx));
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error((sim as { error?: string }).error);
  return { tx, sim };
}

describe("a price that moves before the call lands", () => {
  beforeAll(async () => void (await fund(server, TESTNET.friendbot, me)), 60_000);

  it("lands on the spare fee eight ledgers after simulation, where 5% alone was turned away", async () => {
    const season = await new Agon(me).season.season();
    const sponsor = () => new Contract(DEPLOYMENT.season).call("sponsor", new Address(me).toScVal(), nativeToScVal(season, { type: "u64" }), amount(10_000_000n)); // 1 XLM is the least
    const later = async (fee: (asked: bigint) => bigint) => {
      // The call before it has just extended the storage, so the quote has nothing in it for that.
      const last = await pay(server, kp, () => quote(sponsor()));
      const { tx, sim } = await quote(sponsor());
      const asked = BigInt(sim.minResourceFee);
      const signed = payWith(kp, tx, sim, Number(fee(asked)));
      while ((await server.getLatestLedger()).sequence < last.got.ledger + 8) await new Promise((r) => setTimeout(r, 700));
      const { hash, got } = await sendOnce(server, signed);
      console.info(`asked ${xlm(asked)} XLM, offered ${xlm(fee(asked))}: ${got.status} ${hash}`);
      return got;
    };
    expect(rentWentUp(await later((asked) => asked + asked / 20n))).toBe(true);
    expect((await later(withMargin)).status).toBe("SUCCESS");
  }, 180_000);

  it("is simulated again and sent once more, with the growth on top, when the first offer is too low", async () => {
    const to = StrKey.encodeContract(Keypair.random().rawPublicKey()); // nobody's address, so its balance is a new entry
    const transfer = Operation.invokeContractFunction({ contract: TESTNET.xlm, function: "transfer", args: [new Address(me).toScVal(), new Address(to).toScVal(), amount(1n)] });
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
