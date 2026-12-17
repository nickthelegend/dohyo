/**
 * Squad vaults: an OpenZeppelin smart account whose default context rule has
 * the three members' passkeys as signers and the OZ threshold policy set to 2.
 * The server only deploys it (the relayer is the deployer, so it pays); after
 * that every move needs two member passkey signatures, checked on chain.
 */
import { Address, Keypair, Operation, TransactionBuilder, rpc, xdr, hash } from "@stellar/stellar-sdk";
import { TESTNET } from "@agon/sdk";
import type { SquadMember } from "./store.ts";

function b64urlDecode(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/** Signer::External(webauthn_verifier, pubkey65 || credential_id), the kit's encoding. */
export function memberSigner(m: SquadMember): xdr.ScVal {
  const pub = Buffer.from(m.publicKey, "hex");
  if (pub.length !== 65 || pub[0] !== 4) throw new Error(`member ${m.address}: public key must be 65-byte uncompressed P-256`);
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    new Address(TESTNET.oz.webauthnVerifier).toScVal(),
    xdr.ScVal.scvBytes(Buffer.concat([pub, b64urlDecode(m.credentialId)])),
  ]);
}

export function thresholdPolicy(threshold: number): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: new Address(TESTNET.oz.thresholdPolicy).toScVal(),
      val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("threshold"), val: xdr.ScVal.scvU32(threshold) })]),
    }),
  ]);
}

export async function deployVault(relayer: Keypair, squadId: string, members: SquadMember[], threshold = 2) {
  const server = new rpc.Server(TESTNET.rpcUrl);
  const salt = hash(Buffer.from(`agon-squad:${squadId}`));
  const op = Operation.createCustomContract({
    address: new Address(relayer.publicKey()),
    wasmHash: Buffer.from(TESTNET.oz.accountWasmHash, "hex"),
    salt,
    constructorArgs: [xdr.ScVal.scvVec(members.map(memberSigner)), thresholdPolicy(threshold)],
  });
  const account = await server.getAccount(relayer.publicKey());
  let tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
  tx = await server.prepareTransaction(tx);
  tx.sign(relayer);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`vault deploy rejected: ${sent.errorResult?.toXDR("base64")}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1500 });
  if (res.status !== "SUCCESS") throw new Error(`vault deploy ${res.status}: ${sent.hash}`);
  const vault = Address.fromScVal((res as rpc.Api.GetSuccessfulTransactionResponse).returnValue!).toString();
  return { vault, hash: sent.hash };
}
