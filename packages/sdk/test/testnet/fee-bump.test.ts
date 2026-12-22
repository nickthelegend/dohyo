/** Sends two real calls from a throwaway friendbot account, one stroop apart: the dearest offer a normal transaction can make, and one more. */
import { describe, expect, it } from "vitest";
import { Contract, Keypair, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { FEE_LIMIT, INCLUSION_FEE, TESTNET, patient, payWith, sendOnce, server } from "../../src/index.js";

describe("the 429 XLM limit, on testnet", () => {
  it("takes a normal transaction at the limit and a fee bump just over it, and gives back what neither used", async () => {
    const kp = Keypair.random();
    expect((await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`)).ok).toBe(true);
    const balance = async () => BigInt((await patient(() => server.getAccountEntry(kp.publicKey()))).balance);
    const offer = async (resourceFee: bigint) => {
      const tx = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase })
        .addOperation(new Contract(TESTNET.xlm).call("name"))
        .setTimeout(60)
        .build();
      const sim = await patient(() => server.simulateTransaction(tx));
      if (!rpc.Api.isSimulationSuccess(sim)) throw new Error("simulation failed");
      const signed = payWith(kp, tx, sim, Number(resourceFee));
      const { hash, got } = await sendOnce(server, signed);
      console.info(`${"innerTransaction" in signed ? "fee bump" : "normal"}, offered ${Number(signed.fee) / 1e7} XLM, paid ${Number(got.resultXdr.feeCharged) / 1e7}: ${hash}`);
      expect(got.status).toBe("SUCCESS");
      return BigInt(signed.fee);
    };
    let before = 0n;
    for (let i = 0; i < 15 && !before; i++) before = await balance().catch(() => new Promise<bigint>((r) => setTimeout(() => r(0n), 1000)));
    expect(await offer(FEE_LIMIT - INCLUSION_FEE)).toBe(FEE_LIMIT);
    expect(await offer(FEE_LIMIT - INCLUSION_FEE + 1n)).toBe(FEE_LIMIT + 1n);
    expect(before - (await balance())).toBeLessThan(10_000_000n);
  }, 180_000);
});
