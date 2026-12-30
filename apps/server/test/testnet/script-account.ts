/**
 * A real OpenZeppelin smart account on testnet whose only key is a passkey held by this script: the same contract code,
 * the same verifier and the same signature format as a browser's, without the browser. Friendbot pays for it.
 */
import { createHash, randomBytes } from "node:crypto";
import { p256 } from "@noble/curves/nist.js";
import { Address, Keypair, Operation, TransactionBuilder, hash, rpc, xdr } from "@stellar/stellar-sdk";
import { INCLUSION_FEE, TESTNET, fund, patient, pay, returnOf, server, type SignEntry } from "@dohyo/sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, createWebAuthnSigner, signAuthEntryWithSigners, type AuthDigestSigner } from "smart-account-kit";
import { keepAccount, ownKeypair } from "../../../../scripts/accounts.ts";
import { noteScriptAccount, passkeyAddress } from "../../../../scripts/lib.ts";

const sha = (...b: Uint8Array[]) => createHash("sha256").update(Buffer.concat(b)).digest();

export class ScriptPasskey {
  readonly secret = p256.utils.randomSecretKey();
  readonly publicKey = p256.getPublicKey(this.secret, false);
  readonly credential = randomBytes(32);

  /** What an authenticator does when a site asks for this passkey. */
  at(origin: string): AuthDigestSigner {
    return {
      signer: createWebAuthnSigner(TESTNET.oz.webauthnVerifier, this.publicKey, this.credential.toString("base64url")),
      signAuthDigest: (digest) => {
        const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: Buffer.from(digest).toString("base64url"), origin, crossOrigin: false }));
        // rpId hash, then "user present" and "user verified", then the counter.
        const auth = Buffer.concat([sha(Buffer.from(new URL(origin).hostname)), Buffer.from([0x05, 0, 0, 0, 1])]);
        const sig = p256.sign(sha(auth, sha(client)), this.secret, { prehash: false, lowS: true });
        const pair = (k: string, v: Uint8Array) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: xdr.ScVal.scvBytes(v) });
        return Buffer.from(xdr.ScVal.scvMap([pair("authenticator_data", auth), pair("client_data", client), pair("signature", sig)]).toXDR());
      },
    };
  }
  signEntry(origin: string): SignEntry {
    return (entry, expiration) =>
      signAuthEntryWithSigners(entry, [this.at(origin)], { networkPassphrase: TESTNET.passphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash], contextRuleIds: [0], expiration });
  }
}

const BY = "pnpm --filter @dohyo/server run test:testnet";
/** What these tests leave on testnet isn't somebody: the app marks every account on that list. */
export const ours = (address: string) => (noteScriptAccount(address, BY), address);
/** A key of these tests: kept outside the repository and on that list before anything is sent. */
export const ourKey = () => ownKeypair(BY);

/** Makes the account and returns its address and the transaction that made it. */
export async function makeAccount(passkey: ScriptPasskey, by = BY): Promise<{ address: string; hash: string; fee: bigint }> {
  const payer = ownKeypair(by);
  const address = passkeyAddress(passkey.credential, payer.publicKey());
  keepAccount(address, { passkey: { id: passkey.credential.toString("base64url"), secret: Buffer.from(passkey.secret).toString("hex") } }, by);
  await fund(server, TESTNET.friendbot, payer.publicKey());
  const key = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    new Address(TESTNET.oz.webauthnVerifier).toScVal(),
    xdr.ScVal.scvBytes(Buffer.concat([passkey.publicKey, passkey.credential])),
  ]);
  const op = Operation.createCustomContract({
    address: new Address(payer.publicKey()),
    wasmHash: Buffer.from(TESTNET.oz.accountWasmHash, "hex"),
    salt: hash(passkey.credential),
    constructorArgs: [xdr.ScVal.scvVec([key]), xdr.ScVal.scvMap([])],
  });
  let fee = 0n;
  const { hash: id, got } = await pay(server, payer, async () => {
    const tx = new TransactionBuilder(await server.getAccount(payer.publicKey()), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
    const sim = await patient(() => server.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    fee = BigInt(sim.minResourceFee);
    return { tx, sim };
  });
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${got.status} ${id}`);
  const made = await returnOf<string>(id);
  if (made !== address) throw new Error(`the account is ${made}, and ${address} was put on the list`);
  return { address, hash: id, fee };
}
