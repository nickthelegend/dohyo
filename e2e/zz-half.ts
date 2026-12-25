/**
 * Sends a squad's vote to Stellar testnet with the signatures it has so far, from an account made for it. With one
 * signature the vault's own two-of-three rule refuses it (error 3202 in the policy's `enforce`), and the network keeps
 * the refused transaction. A refused call can't be simulated, so the entries it touches are put together here: what the
 * call itself touches comes from a simulation without signatures, the rest are the vault's own entries, the policy's,
 * the verifiers' and the nonce. If one were missing, the network would refuse for that reason instead: `why` tells.
 * Copyright (c) 2026 Nivesh Gajengi. MIT License.
 */
import { Address, type Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/dist/index.js";
import { ownAccount } from "../scripts/accounts.ts";

const server = new rpc.Server(TESTNET.rpcUrl);
const words = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? String(v) : v));
const sym = xdr.ScVal.scvSymbol, u32 = xdr.ScVal.scvU32;

/** An account that pays for refused calls. Its key is kept and it is on our list before it exists. */
export const sender = () => ownAccount("pnpm demo, kept for the film");

/** `func` and `auth` as the vote has them; `rules`: the vault's rule the vote is signed for. */
export async function sendAsItIs(from: Keypair, v: { func: string; auth: string; contextRuleIds: number[] }) {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(v.auth, "base64") as any;
  const cred = entry.credentials.address ?? entry.credentials.addressV2;
  const vault = cred.address as xdr.ScAddress, id = Address.fromScAddress(vault).toString(), nonce = cred.nonce;
  const make = async (auth: xdr.SorobanAuthorizationEntry[], data?: xdr.SorobanTransactionData) => {
    const b = new TransactionBuilder(await server.getAccount(from.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase })
      .addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.fromXDR(v.func, "base64"), auth })).setTimeout(90);
    if (data) b.setSorobanData(data);
    return b.build();
  };
  const plain = await server.simulateTransaction(await make([]));
  if (!rpc.Api.isSimulationSuccess(plain)) throw new Error(`the call itself doesn't work: ${plain.error}`);
  const call = plain.transactionData;
  const row = (c: string, key: xdr.ScVal, durability: any = xdr.ContractDataDurability.persistent) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(c).toScAddress(), key, durability }));
  const self = (c: string) => row(c, xdr.ScVal.scvLedgerKeyContractInstance());
  const code = async (c: string) => {
    const e = (await server.getLedgerEntries(self(c))).entries[0]!.val as any;
    return xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: e.contractData.val.instance.executable.wasmHash }));
  };
  const { thresholdPolicy: policy, webauthnVerifier, ed25519Verifier } = TESTNET.oz, read: xdr.LedgerKey[] = [];
  for (const c of [id, policy, webauthnVerifier, ed25519Verifier]) read.push(self(c), await code(c));
  for (const rule of v.contextRuleIds) {
    read.push(row(id, xdr.ScVal.scvVec([sym("ContextRuleData"), u32(rule)])), row(policy, xdr.ScVal.scvVec([sym("AccountContext"), new Address(id).toScVal(), u32(rule)])));
  }
  for (let i = 0; i < 4; i++) read.push(row(id, xdr.ScVal.scvVec([sym("SignerData"), u32(i)])), row(id, xdr.ScVal.scvVec([sym("PolicyData"), u32(i)])));
  const used = row(id, xdr.ScVal.scvLedgerKeyNonce(new xdr.ScNonceKey({ nonce })), xdr.ContractDataDurability.temporary);
  const write = [...call.getReadWrite().filter((k) => (k as any).contractData?.key?.type !== "scvLedgerKeyNonce"), used];
  const has = new Set(write.map((k) => k.toXDR("base64")));
  const only = [...call.getReadOnly(), ...read].filter((k) => { const s = k.toXDR("base64"); return !has.has(s) && !!has.add(s); });
  const data = new SorobanDataBuilder(call.build()).setFootprint(only, write).setResources(60_000_000, 0, 6_000).setResourceFee("8000000").build();
  const tx = await make([entry], data);
  tx.sign(from);
  const s = await server.sendTransaction(tx);
  if (s.status !== "PENDING") throw new Error(`not taken: ${s.status} ${words(s.errorResult)}`);
  const r = await server.pollTransaction(s.hash, { attempts: 40, sleepStrategy: () => 700 });
  if (r.status === "NOT_FOUND") throw new Error(`${s.hash} never came into a ledger`);
  const all = words("diagnosticEventsXdr" in r ? r.diagnosticEventsXdr : []);
  return { hash: s.hash, status: r.status as string, why: { rule: all.includes("3202"), missing: /exceededLimit|footprint/i.test(all) }, events: all };
}
