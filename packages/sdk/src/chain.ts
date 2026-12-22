/**
 * Contract access for Agon: typed reads (simulations, no fee) and assembled
 * write transactions that any signer can finish: a Stellar keypair (keeper,
 * scripts), a passkey smart account (kit.signAndSubmit) or a session key
 * (signAuthEntryWithSigners + relay).
 */
import { contract, rpc, scValToNative, Keypair, SorobanDataBuilder } from "@stellar/stellar-sdk";
import { SPECS } from "./specs.js";
import { DEPLOYMENT } from "./deployment.js";
import { TESTNET } from "./network.js";
import { AgonError, CLASH_ERRORS, ROOMS_ERRORS, ROYALE_ERRORS, SEASON_ERRORS, SQUADS_ERRORS, explain } from "./errors.js";
import { sendTwice, withMargin } from "./fees.js";

export type ContractName = "clash" | "rooms" | "royale" | "season" | "squads" | "reflector";
export type Tx<T = unknown> = contract.AssembledTransaction<T>;

const ERRORS: Record<ContractName, Record<number, string>> = {
  clash: CLASH_ERRORS,
  rooms: ROOMS_ERRORS,
  royale: ROYALE_ERRORS,
  season: SEASON_ERRORS,
  squads: SQUADS_ERRORS,
  reflector: { 5: "InvalidTimestamp" },
};

export function contractId(name: Exclude<ContractName, "reflector">): string {
  const id = DEPLOYMENT[name];
  if (!id) throw new AgonError(`Setup required: no ${name} contract in deployments (run pnpm deploy:testnet)`);
  return id;
}

export const server = new rpc.Server(TESTNET.rpcUrl);

/** Unwraps a contract `Result` (ok value or a named contract error). */
function unwrap<T>(v: unknown, errors: Record<number, string>): T {
  if (v && typeof v === "object" && "isErr" in v && typeof (v as { isErr: unknown }).isErr === "function") {
    const r = v as { isErr(): boolean; unwrap(): T; unwrapErr(): { message?: string; code?: number } };
    if (r.isErr()) {
      const err = r.unwrapErr();
      if (typeof err?.code === "number") {
        const name = errors[err.code] ?? `ContractError${err.code}`;
        throw explain(`Error(Contract, #${err.code}) ${name}`, errors);
      }
      throw explain(err?.message ?? JSON.stringify(err), errors);
    }
    return r.unwrap();
  }
  return v as T;
}

/** The public testnet RPC sheds load with "preflight queue full; retry later". So: retry, a little later. */
export async function patient<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const text = `${(e as Error)?.message ?? ""} ${JSON.stringify(e) ?? ""}`;
      if (i >= tries || !/queue full|-32004|\b429\b|Too Many Requests/i.test(text)) throw e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
  }
}

export class Handle {
  readonly client: contract.Client;
  constructor(
    readonly name: ContractName,
    readonly id: string,
    readonly source: string = TESTNET.readAccount,
  ) {
    this.client = new contract.Client(new contract.Spec(SPECS[name]), {
      contractId: id,
      rpcUrl: TESTNET.rpcUrl,
      networkPassphrase: TESTNET.passphrase,
      publicKey: source,
    });
  }

  private method(m: string) {
    const fn = (this.client as unknown as Record<string, unknown>)[m];
    if (typeof fn !== "function") throw new AgonError(`${this.name} has no method ${m}`);
    return fn as (args?: object, opts?: object) => Promise<Tx>;
  }

  get errors() {
    return ERRORS[this.name];
  }

  /** Simulates a call and returns its value. */
  async read<T>(m: string, args?: object): Promise<T> {
    let tx: Tx;
    try {
      tx = await patient(() => this.method(m)(args, { simulate: true }));
    } catch (e) {
      throw explain(e, this.errors);
    }
    const sim = tx.simulation;
    if (sim && rpc.Api.isSimulationError(sim)) throw explain(sim.error, this.errors);
    return unwrap<T>(tx.result, this.errors);
  }

  /** Builds and simulates a write; throws a named error if the simulation fails. */
  async build(m: string, args?: object): Promise<Tx> {
    let tx: Tx;
    try {
      tx = await patient(() => this.method(m)(args));
    } catch (e) {
      throw explain(e, this.errors);
    }
    const sim = tx.simulation;
    if (sim && rpc.Api.isSimulationError(sim)) throw explain(sim.error, this.errors);
    unwrap(tx.result, this.errors);
    return tx;
  }
}

export interface Sent<T> {
  hash: string;
  result: T;
  ledger?: number;
}

/** A transaction that passed simulation and failed on the ledger: almost always somebody else's call landed first. */
export const LOST_RACE = "Someone else's transaction landed first";

/** Signs and sends with a Stellar keypair that is the tx source (keeper, scripts). */
export async function sendWithKeypair<T>(h: Handle, tx: Tx, kp: Keypair): Promise<Sent<T>> {
  if (h.source !== kp.publicKey()) throw new AgonError("the handle's source must be the signing keypair");
  const signer = contract.basicNodeSigner(kp, TESTNET.passphrase);
  let next: Tx | null = tx;
  const once = async () => {
    // The second time round it is a new transaction: a new sequence number, simulated at the new price.
    const t = next ?? ((await contract.AssembledTransaction.build(tx.options)) as Tx);
    next = null;
    const data = t.simulationData.transactionData; // throws what simulation said, if it failed
    // The SDK signs for the fee in this field.
    (t as unknown as { simulationTransactionData: unknown }).simulationTransactionData = new SorobanDataBuilder(data).setResourceFee(withMargin(BigInt(data.resourceFee))).build();
    const sent = await t.signAndSend({ signTransaction: signer.signTransaction });
    return { sent, res: sent.getTransactionResponse as rpc.Api.GetTransactionResponse | undefined };
  };
  try {
    const { sent, res } = await sendTwice(once);
    const resp = res as rpc.Api.GetSuccessfulTransactionResponse | undefined;
    const hash = resp?.txHash ?? sent.sendTransactionResponse?.hash ?? "";
    // The SDK hands back a failed transaction with its simulated result, so check the ledger's own answer.
    if (res?.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new AgonError(`${LOST_RACE} (${res?.status ?? "not sent"} ${hash})`);
    const result = resp?.returnValue === undefined ? (undefined as T) : unwrap<T>(sent.result, h.errors);
    return { hash, result, ledger: resp?.ledger };
  } catch (e) {
    throw explain(e, h.errors);
  }
}

/** What a sent transaction really returned, read from the ledger. */
export async function returnOf<T>(hash: string): Promise<T> {
  const r = await patient(() => server.getTransaction(hash));
  if (r.status !== rpc.Api.GetTransactionStatus.SUCCESS || !r.returnValue) throw new AgonError(`no return value for ${hash} (${r.status})`);
  return scValToNative(r.returnValue) as T;
}

/**
 * The simulated return value of a built write, with a contract `Result` unwrapped. For something new (a clash, a
 * squad) it is only the expected number: another one may land first. After sending, ask `returnOf`.
 */
export function resultOf<T>(tx: Tx): T {
  return unwrap<T>(tx.result, {});
}
