/**
 * What testnet says about a name that comes with a call, through the real relay. Testnet checks an entry's signature
 * only when the call needs that entry, and goes through with any other lying beside it.
 */
import { Address, Contract, Keypair, authorizeEntry, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { TESTNET, server, withName, type Named } from "@dohyo/sdk";
import { ensureFunded } from "../../src/keys.ts";
import { Relay } from "../../src/relay.ts";
import { ours } from "./script-account.ts";

test("only the account whose signature the call used up gets its name", async () => {
  const [ada, bo, payer] = Array.from({ length: 3 }, () => Keypair.random()) as [Keypair, Keypair, Keypair];
  for (const k of [ada, bo, payer]) ours(k.publicKey());
  await Promise.all([ada, bo, payer].map((k) => ensureFunded(k)));
  const body = new Contract(TESTNET.xlm).call("transfer", new Address(ada.publicKey()).toScVal(), new Address(payer.publicKey()).toScVal(), nativeToScVal(10_000_000n, { type: "i128" })).body;
  if (body.type !== "invokeHostFunction" || body.invokeHostFunctionOp.hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const func = body.invokeHostFunctionOp.hostFunction;
  const until = (await server.getLatestLedger()).sequence + 100;
  const unsigned = (who: Keypair, n: Named) =>
    withName(new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: Address.fromString(who.publicKey()).toScAddress(), nonce: 1n, signatureExpirationLedger: until, signature: xdr.ScVal.scvVoid() })),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.invokeContract), subInvocations: [] }),
    }), who.publicKey(), n)!;

  const relay = new Relay(payer);
  const told: unknown[] = [];
  relay.named = (...x) => told.push(x);
  const send = async (adas: Named, named: Named) => {
    const auth = [unsigned(bo, taken), await authorizeEntry(unsigned(ada, adas), ada, until, TESTNET.passphrase)];
    return relay.handle({ func: func.toXDR("base64"), auth: auth.map((e) => e.toXDR("base64")), named }, "127.0.0.1");
  };
  const taken = { name: "Taken", salt: "ff".repeat(16) };
  const [first, second] = [{ name: "Ada", salt: "01".repeat(16) }, { name: "Ada", salt: "02".repeat(16) }];

  const beside = await send(first, taken);
  console.log(`with an unsigned entry of ${bo.publicKey()} beside it, for its name: ${JSON.stringify(beside)}`);
  expect(beside).toMatchObject({ success: true });
  expect(told).toEqual([]);

  const own = await send(second, second);
  console.log(`for the name of ${ada.publicKey()}, who signed: ${JSON.stringify(own)}`);
  expect(own).toMatchObject({ success: true });
  expect(told).toEqual([[ada.publicKey(), second, own.data!.hash]]);
}, 180_000);
