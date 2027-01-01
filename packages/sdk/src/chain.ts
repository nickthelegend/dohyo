/**
 * Contract access for Dohyo: typed reads (simulations, no fee) and assembled
 * write transactions that any signer can finish: a Stellar keypair (keeper,
 * scripts), a passkey smart account (kit.signAndSubmit) or a session key
 * (signAuthEntryWithSigners + relay).
 */
import { Account, contract, rpc, scValToNative, Keypair, Operation, StrKey, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { SPECS } from "./specs.js";
import { DEPLOYMENT } from "./sets.js";
import { TESTNET } from "./network.js";
import { AgonError, NOT_ENOUGH, CLASH_ERRORS, ROOMS_ERRORS, ROYALE_ERRORS, SEASON_ERRORS, SQUADS_ERRORS, QUICK_ERRORS, LIVE_ERRORS, explain } from "./errors.js";
import { INCLUSION_FEE, pay, roomy } from "./fees.js";

export type ContractName = "clash" | "rooms" | "royale" | "season" | "squads" | "quick" | "live" | "reflector";
export type Tx<T = unknown> = contract.AssembledTransaction<T>;

const ERRORS: Record<ContractName, Record<number, string>> = {
  clash: CLASH_ERRORS,
  rooms: ROOMS_ERRORS,
  royale: ROYALE_ERRORS,
  season: SEASON_ERRORS,
  squads: SQUADS_ERRORS,
  quick: QUICK_ERRORS,
  live: LIVE_ERRORS,
  reflector: { 5: "InvalidTimestamp" },
};

/** The contract in use today. */
export function contractId(name: Exclude<ContractName, "reflector">): string {
  const id = DEPLOYMENT[name];
  if (!id) throw new AgonError(`Setup required: no ${name} contract in deployments (run pnpm deploy:testnet)`);
  return id;
}

// On the class, because the passkey kit makes servers of its own.
roomy(rpc.Server.prototype);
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

/** What a player reads when testnet still sheds load after a few tries. */
export const BUSY = "Stellar testnet is busy right now. Try again in a moment.";

/** The public testnet RPC sheds load with "preflight queue full; retry later". So: retry, a little later. */
export async function patient<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const text = `${(e as Error)?.message ?? ""} ${JSON.stringify(e) ?? ""}`;
      const busy = /queue full|-32004|\b429\b|Too Many Requests/i.test(text);
      if (!busy && !text.includes(`Account not found: ${TESTNET.readAccount}`)) throw e;
      if (i >= tries) throw busy ? new AgonError(BUSY, undefined, "Busy") : e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
  }
}

/**
 * The XLM contract's "not enough" carries number 10, which each game contract uses for something else. The number alone
 * would tell a player short of XLM that a clash is reserved for somebody else, so the contract that failed is checked.
 */
function short(sim: rpc.Api.SimulateTransactionErrorResponse): AgonError | undefined {
  for (const e of sim.events) {
    const { contractId, body } = e.event;
    if (!contractId || StrKey.encodeContract(contractId.value) !== TESTNET.xlm) continue;
    const data = scValToNative(body.v0.data) as unknown;
    if (Array.isArray(data) && /balance/.test(String(data[0]))) return new AgonError(NOT_ENOUGH, 10, "NotEnoughXlm");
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
      server,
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
    if (sim && rpc.Api.isSimulationError(sim)) throw short(sim) ?? explain(sim.error, this.errors);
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
    if (sim && rpc.Api.isSimulationError(sim)) throw short(sim) ?? explain(sim.error, this.errors);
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

/** The same call with the same sequence number, before simulation put a fee on it. */
function bare(built: Transaction): Transaction {
  const op = built.operations[0] as Operation.InvokeHostFunction;
  return new TransactionBuilder(new Account(built.source, String(BigInt(built.sequence) - 1n)), { fee: INCLUSION_FEE.toString(), networkPassphrase: built.networkPassphrase })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: op.auth }))
    .setTimeout(60)
    .build();
}

/** Signs and sends with a Stellar keypair that is the tx source (keeper, house bots, scripts). */
export async function sendWithKeypair<T>(h: Handle, tx: Tx, kp: Keypair, beforeSign?: (built: Tx) => Promise<void>): Promise<Sent<T>> {
  if (h.source !== kp.publicKey()) throw new AgonError("the handle's source must be the signing keypair");
  let next: Tx | null = tx;
  let t = tx;
  // Every time after the first it is a new transaction: a new sequence number, simulated at the new price.
  const make = async () => {
    t = next ?? ((await contract.AssembledTransaction.build(tx.options)) as Tx);
    next = null;
    if (t.isReadCall) throw new AgonError("this call changes nothing, so it wasn't sent"); // throws what simulation said, if it failed
    if (t.needsNonInvokerSigningBy().length) throw new AgonError("this call needs somebody else's signature too");
    await beforeSign?.(t);
    return { tx: bare(t.built!), sim: t.simulation as rpc.Api.SimulateTransactionSuccessResponse };
  };
  try {
    const { hash, got: res } = await pay(server, kp, make);
    if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new AgonError(`${LOST_RACE} (${res.status} ${hash})`);
    const result = res.returnValue === undefined ? (undefined as T) : unwrap<T>(t.options.parseResultXdr(res.returnValue), h.errors);
    return { hash, result, ledger: res.ledger };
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
