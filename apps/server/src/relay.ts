/**
 * Fee-sponsoring relay. Smart accounts (passkeys) can't pay fees, so the app
 * posts `{ func, auth }` (the smart-account-kit RelayerClient format) and the
 * relay wraps it in a transaction it pays for. The relay never holds a
 * player's authority: it only submits auth entries the player's passkey or
 * session key already signed, and the network re-checks them.
 *
 * It sponsors only: calls into Agon's three contracts, XLM SAC transfers,
 * smart accounts calling themselves (session-key rules), and deployments of
 * the OpenZeppelin smart-account wasm (new wallets and squad vaults).
 */
import {
  Keypair, Operation, TransactionBuilder, rpc, xdr, Address, StrKey, SorobanDataBuilder,
} from "@stellar/stellar-sdk";
import { DEPLOYMENT, TESTNET } from "@agon/sdk";

export interface RelayResult {
  success: boolean;
  data?: { hash: string; status: string; ledger?: number };
  error?: string;
  code?: string;
}

const MAX_RESOURCE_FEE = 50_000_000n; // 5 XLM

export function allowedTargets(): Set<string> {
  return new Set([DEPLOYMENT.clash, DEPLOYMENT.rooms, DEPLOYMENT.royale, TESTNET.xlm].filter(Boolean) as string[]);
}

/** The address an auth entry authorises for (any address-credential variant), or null for source-account auth. */
export function credentialAddress(a: xdr.SorobanAuthorizationEntry): string | null {
  const c = a.credentials;
  if (c.type === "sorobanCredentialsAddress") return Address.fromScAddress(c.address.address).toString();
  if (c.type === "sorobanCredentialsAddressV2") return Address.fromScAddress(c.addressV2.address).toString();
  if (c.type === "sorobanCredentialsAddressWithDelegates") return Address.fromScAddress(c.addressWithDelegates.addressCredentials.address).toString();
  return null;
}

/** Why a host function is refused, or null if the relay sponsors it. */
export function refusal(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], targets = allowedTargets()): string | null {
  const t = func.type;
  if (func.type === "hostFunctionTypeInvokeContract") {
    const target = Address.fromScAddress(func.invokeContract.contractAddress).toString();
    if (targets.has(target)) return null;
    // A smart account calling itself (kit admin ops such as adding a session-key rule).
    const self = auth.some((a) => credentialAddress(a) === target);
    if (self && StrKey.isValidContract(target)) return null;
    const who = auth.map((a) => `${a.credentials.type}:${credentialAddress(a) ?? "-"}`).join(", ");
    return `relay does not sponsor calls to ${target}${who ? ` (auth: ${who})` : ""}`;
  }
  if (func.type === "hostFunctionTypeCreateContractV2" || func.type === "hostFunctionTypeCreateContract") {
    const exe = func.type === "hostFunctionTypeCreateContractV2" ? func.createContractV2.executable : func.createContract.executable;
    if (exe.type !== "contractExecutableWasm") return "relay only deploys wasm contracts";
    const hash = Buffer.from(exe.wasmHash.toBytes()).toString("hex");
    if (hash !== TESTNET.oz.accountWasmHash) return `relay only deploys the OZ smart account wasm, not ${hash}`;
    return null;
  }
  return `relay does not sponsor ${t}`;
}

export class Relay {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    readonly kp: Keypair,
    readonly server = new rpc.Server(TESTNET.rpcUrl),
  ) {}

  /** Serialises submissions so the relay account's sequence numbers never collide. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async handle(body: { func?: string; auth?: string[]; xdr?: string }): Promise<RelayResult> {
    if (body.xdr) return { success: false, error: "this relay takes { func, auth } only", code: "INVALID_PARAMS" };
    if (!body.func || !Array.isArray(body.auth)) return { success: false, error: "missing func or auth", code: "INVALID_PARAMS" };
    let func: xdr.HostFunction;
    let auth: xdr.SorobanAuthorizationEntry[];
    try {
      func = xdr.HostFunction.fromXDR(body.func, "base64");
      auth = body.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64"));
    } catch (e) {
      return { success: false, error: `bad XDR: ${(e as Error).message}`, code: "INVALID_XDR" };
    }
    const why = refusal(func, auth);
    if (why) return { success: false, error: why, code: "UNAUTHORIZED" };
    return this.serial(() => this.submit(func, auth));
  }

  private async submit(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Promise<RelayResult> {
    const account = await this.server.getAccount(this.kp.publicKey());
    let tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: TESTNET.passphrase })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(60)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return { success: false, error: sim.error, code: "SIMULATION_FAILED" };
    const data = sim.transactionData.build();
    const fee = BigInt(data.resourceFee.toString());
    if (fee > MAX_RESOURCE_FEE) return { success: false, error: `resource fee ${fee} over the relay cap`, code: "FEE_LIMIT_EXCEEDED" };
    const padded = new SorobanDataBuilder(data.toXDR("base64")).setResourceFee(fee + fee / 4n).build();
    tx = TransactionBuilder.cloneFrom(tx, { fee: (100000n + fee + fee / 4n).toString(), sorobanData: padded }).build();
    tx.sign(this.kp);
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === "ERROR") return { success: false, error: `send failed: ${sent.errorResult?.toXDR("base64")}`, code: "ONCHAIN_FAILED" };
    const res = await this.server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
    if (res.status !== "SUCCESS") return { success: false, error: `transaction ${res.status}: ${sent.hash}`, code: "ONCHAIN_FAILED", data: { hash: sent.hash, status: res.status } };
    return { success: true, data: { hash: sent.hash, status: "SUCCESS", ledger: res.ledger } };
  }
}
