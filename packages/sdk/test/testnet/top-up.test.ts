/** An account that is almost empty pays for a real call: it has to top itself up first. Nobody else uses it. */
import { expect, it } from "vitest";
import { Address, Asset, Keypair, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { INCLUSION_FEE, TESTNET, patient, pay, sendOnce, server, spendable } from "../../src/index.js";
import { ownAccount } from "../../../../scripts/accounts.js";

it("gets itself 10,000 test XLM from friendbot when a call costs more than it has", async () => {
  const [kp, other] = [await ownAccount("pnpm test:testnet"), await ownAccount("pnpm test:testnet")];
  const me = kp.publicKey();
  const have = (await server.getAccountEntry(me)).balance;
  // Leave 1.01 XLM: 1 has to stay in the account, and a new storage entry costs more than 0.01 on any day.
  const drain = new TransactionBuilder(await server.getAccount(me), { fee: "10000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.payment({ destination: other.publicKey(), asset: Asset.native(), amount: (Number(have) / 1e7 - 1.01).toFixed(7) }))
    .setTimeout(60)
    .build();
  drain.sign(kp);
  expect((await sendOnce(server, drain)).got.status).toBe("SUCCESS");
  const before = await spendable(server, me);
  expect(before).toBeLessThan(100_000n + 1n);

  const said: boolean[] = [];
  let asked = 0n;
  const nobody = StrKey.encodeContract(Keypair.random().rawPublicKey());
  const make = async () => {
    const tx = new TransactionBuilder(await server.getAccount(me), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase })
      .addOperation(Operation.invokeContractFunction({ contract: TESTNET.xlm, function: "transfer", args: [new Address(me).toScVal(), new Address(nobody).toScVal(), nativeToScVal(1n, { type: "i128" })] }))
      .setTimeout(60)
      .build();
    const sim = await patient(() => server.simulateTransaction(tx));
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error((sim as { error?: string }).error);
    asked = BigInt(sim.minResourceFee);
    return { tx, sim };
  };
  const { hash, got } = await pay(server, kp, make, { onTopUp: (busy) => said.push(busy) });
  const after = await spendable(server, me);
  console.info(`had ${Number(before) / 1e7} XLM, asked ${Number(asked) / 1e7}, paid ${Number(got.resultXdr.feeCharged) / 1e7} (${hash}), has ${Number(after) / 1e7}: https://stellar.expert/explorer/testnet/account/${me}`);
  expect(asked).toBeGreaterThan(before);
  expect(got.status).toBe("SUCCESS");
  expect(said).toEqual([true, false]);
  expect(after).toBeGreaterThan(before + 90_000_000_000n);
}, 240_000);
