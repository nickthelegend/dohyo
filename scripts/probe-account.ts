/**
 * The smart-account auth path without a browser: an OZ smart account whose
 * default rule is one Ed25519 key, then a Rooms deposit (two auth contexts:
 * deposit + the XLM transfer under it) and a bet, both relayed by the Agon
 * server. Prints the simulation's diagnostic events if a step fails. Session
 * rules need the kit's admin path, so the browser e2e covers those.
 *
 *   pnpm tsx scripts/probe-account.ts        (needs the agon server on :8787)
 */
import { Address, Keypair, Operation, TransactionBuilder, hash, rpc, xdr, scValToNative } from "@stellar/stellar-sdk";
import { Ed25519Signer, KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import { Agon, TESTNET, credentialAddress, ruleIdsFor, hostCall, relay, contractId, xlmToStroops } from "../packages/sdk/src/index.ts";
import { identity, server } from "./lib.ts";

const RELAY = process.env.AGON_RELAY ?? "http://localhost:8787/relay";
const SCHEME = KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash];
const deployer = identity("deployer");
const owner = Keypair.random();

const ed = (kp: Keypair) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("External"), new Address(TESTNET.oz.ed25519Verifier).toScVal(), xdr.ScVal.scvBytes(kp.rawPublicKey())]);

async function sendOwn(op: xdr.Operation, label: string) {
  const acct = await server.getAccount(deployer.publicKey());
  let tx = new TransactionBuilder(acct, { fee: "1000000", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
  tx = await server.prepareTransaction(tx);
  tx.sign(deployer);
  const s = await server.sendTransaction(tx);
  const r = await server.pollTransaction(s.hash, { attempts: 40, sleepStrategy: () => 1500 });
  if (r.status !== "SUCCESS") throw new Error(`${label}: ${r.status} ${s.hash}`);
  console.log(`${label}: ${s.hash}`);
  return r as rpc.Api.GetSuccessfulTransactionResponse;
}

/** Signs the account's entries with `signer` under `ruleIds`, simulates with diagnostics, then relays. */
async function viaRelay(account: string, built: { toXDR(): string } & object, signer: Ed25519Signer, ruleId: number, label: string) {
  const call = hostCall(built as never);
  const latest = await server.getLatestLedger();
  const auth: string[] = [];
  for (const a of call.auth) {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
    const mine = credentialAddress(e) === account;
    auth.push(mine ? (await signAuthEntryWithSigners(e, [signer], { networkPassphrase: TESTNET.passphrase, authDigestScheme: SCHEME, contextRuleIds: ruleIdsFor(e, ruleId), expiration: latest.sequence + 60 })).toXDR("base64") : a);
  }
  const src = await server.getAccount(deployer.publicKey());
  const tx = new TransactionBuilder(src, { fee: "100000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.fromXDR(call.func, "base64"), auth: auth.map((x) => xdr.SorobanAuthorizationEntry.fromXDR(x, "base64")) }))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    console.log(`${label} SIMULATION FAILED: ${sim.error}`);
    for (const ev of (sim as { events?: xdr.DiagnosticEvent[] }).events ?? []) {
      try {
        const b = ev.event.body.v0;
        console.log("  ev", b.topics.map((t: xdr.ScVal) => JSON.stringify(scValToNative(t), (_, v) => (typeof v === "bigint" ? v.toString() : v))).join(" "), JSON.stringify(scValToNative(b.data), (_, v) => (typeof v === "bigint" ? v.toString() : v)).slice(0, 300));
      } catch (e) {
        console.log("  ev (undecoded)", String(e).slice(0, 80));
      }
    }
    process.exit(1);
  }
  const r = await relay(RELAY, { func: call.func, auth });
  console.log(`${label}: ${r.data.hash}`);
}

// 1. account with an Ed25519 owner as its only default signer
const d = await sendOwn(
  Operation.createCustomContract({ address: new Address(deployer.publicKey()), wasmHash: Buffer.from(TESTNET.oz.accountWasmHash, "hex"), salt: hash(owner.rawPublicKey()), constructorArgs: [xdr.ScVal.scvVec([ed(owner)]), xdr.ScVal.scvMap([])] }),
  "deploy account",
);
const account = Address.fromScVal(d.returnValue!).toString();
console.log("account", account);

// 2. fund it with 10 XLM from the deployer (invoker auth)
await sendOwn(Operation.invokeContractFunction({ contract: TESTNET.xlm, function: "transfer", args: [new Address(deployer.publicKey()).toScVal(), new Address(account).toScVal(), xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: 0n as never, lo: 100_000_000n as never }))] }), "fund 10 XLM");

const ownerSigner = new Ed25519Signer(owner, TESTNET.oz.ed25519Verifier);
const agon = new Agon(TESTNET.readAccount);

// 3. deposit 5 XLM into the Rooms wallet, signed by the owner (rule 0)
await viaRelay(account, (await agon.rooms.deposit(account, xlmToStroops("5"))).built!, ownerSigner, 0, "deposit (owner)");

// 4. bet 1 XLM, signed by the owner key under the default rule
const now = Math.floor(Date.now() / 1000);
const lock = now - (now % 300) + 300;
const room = Number(process.env.AGON_ROOM ?? 1);
await viaRelay(account, (await agon.rooms.bet(account, room, lock, true, xlmToStroops("1"))).built!, ownerSigner, 0, "bet (owner)");
console.log("smart-account deposit + bet through the relay ok");
