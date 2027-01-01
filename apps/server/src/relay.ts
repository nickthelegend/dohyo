/**
 * Fee-sponsoring relay. Smart accounts (passkeys) can't pay fees, so the app
 * posts `{ func, auth }` (the smart-account-kit RelayerClient format) and the
 * relay wraps it in a transaction it pays for. The relay never holds a
 * player's authority: it only submits auth entries the player's passkey or
 * session key already signed, and the network re-checks them.
 *
 * It sponsors only: calls into Dohyo's own contracts, XLM SAC transfers,
 * smart accounts changing their own keys and rules (session keys), and deployments of
 * the OpenZeppelin smart-account wasm (new wallets and squad vaults).
 */
import { Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, scValToNative, rpc, xdr, Address, StrKey } from "@stellar/stellar-sdk";
import { AgonError, DEPLOYMENT, INCLUSION_FEE, LIVE_COINS, QUICK_COINS, SentError, TESTNET, TOO_DEAR, WALLET_LIMIT, WELCOME, allSets, credentialAddress, isNamed, namedBy, patient, pay, xlmBalance, usedName, xlmToStroops, type Named } from "@dohyo/sdk";
import { OUTDATED, clock, entryOf, outdated, startOf, tooClose } from "./bells.ts";
import { playersOf, type Answer } from "./social/play.ts";

export interface RelayResult {
  success: boolean;
  data?: { hash: string; status: string; ledger?: number };
  error?: string;
  code?: string;
}

export function allowedTargets(): Set<string> {
  return new Set([...allSets().flatMap((s) => [s.clash, s.rooms, s.royale, s.season]), DEPLOYMENT.squads, ...[DEPLOYMENT.quick, DEPLOYMENT.live].filter((x) => x !== undefined), TESTNET.xlm]);
}

interface Bells {
  now(): Promise<number>;
  start(kind: "clash" | "royale", id: bigint): Promise<number | null>;
}

const OWN_RULES = new Set(["add_context_rule", "remove_context_rule", "update_context_rule_name", "update_context_rule_valid_until", "add_signer", "batch_add_signer", "remove_signer", "add_policy", "remove_policy"]);

/** Why a host function is refused, or null if the relay sponsors it. */
export function refusal(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], targets = allowedTargets()): string | null {
  const t = func.type;
  if (func.type === "hostFunctionTypeInvokeContract") {
    const target = Address.fromScAddress(func.invokeContract.contractAddress).toString();
    if (targets.has(target)) return null;
    // A smart account changing its own keys and rules, such as adding a session key. Not its `execute`: any call to any
    // contract fits in there, and this relay wouldn't see it.
    const self = auth.some((a) => credentialAddress(a) === target);
    if (self && StrKey.isValidContract(target)) return OWN_RULES.has(String(func.invokeContract.functionName)) ? null : "relay sponsors only an account's own keys and rules here";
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

const DAY = 24 * 3_600_000;
/** Calls go out one after the other, some seconds each. Nobody should wait behind more than this. */
const MOST_WAITING = { visitor: 5, all: 30 };

/** Who a request counts as: its IPv4 address, or the /64 network of an IPv6 one, since one person has all of that. */
export function visitorOf(ip: string): string {
  const v4 = /\d+\.\d+\.\d+\.\d+$/.exec(ip);
  if (v4) return v4[0];
  const [head, tail] = ip.split("::").map((x) => x.split(":").filter(Boolean));
  const all = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  return all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":");
}

/** What each visitor has cost the relay in the last day. One visitor may spend what one wallet could: 49,995 XLM. */
export class Allowance {
  private spent = new Map<string, { at: number; fee: bigint }[]>();
  constructor(readonly limit = WALLET_LIMIT) {}

  left(who: string, now = Date.now()): bigint {
    const recent = (this.spent.get(who) ?? []).filter((x) => now - x.at < DAY);
    if (recent.length) this.spent.set(who, recent);
    else this.spent.delete(who);
    return recent.reduce((n, x) => n - x.fee, this.limit);
  }
  add(who: string, fee: bigint, now = Date.now()) {
    this.spent.set(who, [...(this.spent.get(who) ?? []), { at: now, fee }]);
    for (const x of this.spent.keys()) this.left(x, now); // forgets everyone who hasn't been back for a day
  }
}

/** What a test key may pick on this contract. Null for every contract but the Live bout's and the first quick bout's. */
const guestCoins = (contract: string): readonly string[] | null => (contract === DEPLOYMENT.live ? LIVE_COINS : contract === DEPLOYMENT.quick ? QUICK_COINS : null);

/** The guest route never accepts a transfer, deployment, join or arbitrary contract call.
 * Check the actual invocation, not just an entry alongside it. Stellar verifies its signature. */
function guestAction(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], payer: string) {
  if (func.type !== "hostFunctionTypeInvokeContract" || auth.length !== 1) return null;
  const call = func.invokeContract;
  const coins = guestCoins(Address.fromScAddress(call.contractAddress).toString());
  if (!coins) return null;
  const who = credentialAddress(auth[0]);
  const root = auth[0].rootInvocation.function;
  if (!who || !StrKey.isValidEd25519PublicKey(who) || who === payer ||
      root.type !== "sorobanAuthorizedFunctionTypeContractFn" || root.contractFn.toXDR("base64") !== call.toXDR("base64")) return null;
  const [player, coin, stake] = call.args.map((a) => scValToNative(a));
  if (player !== who) return null;
  if (String(call.functionName) === "take_back" && call.args.length === 1) return "back";
  if (String(call.functionName) === "open" && call.args.length === 3 && coins.includes(coin as string) &&
      [1n, 2n, 5n].some((n) => n * 10_000_000n === stake)) return "open";
  return null;
}

export class Relay {
  /** True while the relay is getting itself more test XLM, so the app can say so. */
  toppingUp = false;
  readonly allowance = new Allowance();
  private readonly guestOpens = new Allowance(30n);
  private readonly welcomed = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly waiting = new Map<string, number>();
  /** Told about every account whose fight a call from here opens or joins. */
  onPlayer?: (address: string) => void;
  /** Players' own limits: counts what a call starts before it is paid for, or says why this app won't start it. */
  plays?: (func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]) => Answer;
  /** Told the name that an account signed for together with a call, once that call has used the signature up. */
  named?: (address: string, named: Named, hash: string) => void;
  /** Why this visitor has sent, or made accounts, too often for now. */
  often?: (what: "send" | "account", visitor: string) => string | null;
  /** Why a fight on this coin would only tie, or null (still.ts). It may ask testnet, and throws when that doesn't answer. */
  still?: (func: xdr.HostFunction) => Promise<string | null>;
  /** Why a Live bout can't be started now: without live prices nobody could win it. */
  noPrices?: (func: xdr.HostFunction) => string | null;
  constructor(
    readonly kp: Keypair,
    readonly server = new rpc.Server(TESTNET.rpcUrl),
    /** The time in seconds, and when a fight's or a royale's opening bell is, both from testnet. */
    private readonly bells: Bells = { now: clock, start: startOf },
    private readonly isBot: (who: string) => boolean = () => false,
  ) {}

  /** Serialises submissions so the relay account's sequence numbers never collide. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** `visitor` is whose allowance pays: an IP address. */
  async handle(body: { func?: string; auth?: string[]; xdr?: string; named?: unknown }, visitor: string, guest = false): Promise<RelayResult> {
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
    const dark = this.noPrices?.(func);
    if (dark) return { success: false, error: dark, code: "NO_PRICES" };
    // The same new-account budget for a plain account that opens a bout, on either HTTP route.
    const plainOpen = func.type === "hostFunctionTypeInvokeContract" &&
      guestCoins(Address.fromScAddress(func.invokeContract.contractAddress).toString()) !== null &&
      String(func.invokeContract.functionName) === "open" && playersOf(func).some((a) => a.startsWith("G"));
    if (guest || plainOpen) {
      const action = guestAction(func, auth, this.kp.publicKey());
      if (!action || body.named !== undefined)
        return { success: false, code: "UNAUTHORIZED", error: "This test key can only open a bout or take it back." };
      if (action === "open") {
        const slow = this.tooMuch("account", visitor);
        if (slow) return slow;
        if (this.guestOpens.left(visitor) < 1n || this.allowance.left(visitor) <= 0n)
          return { success: false, code: "VISITOR_LIMIT", error: "Today’s free bouts are used up. Try again tomorrow." };
        this.guestOpens.add(visitor, 1n);
      }
    }
    const why = refusal(func, auth);
    if (why) return { success: false, error: why, code: "UNAUTHORIZED" };
    const named = body.named === undefined ? null : isNamed(body.named) ? body.named : undefined;
    const whose = named && namedBy(auth, named);
    if (named === undefined || (named && !whose)) return { success: false, error: "That isn't the name this was signed for. Nothing was sent.", code: "INVALID_PARAMS" };
    // Before it is sent: the house may see the new fight on chain sooner than this call returns.
    for (const who of playersOf(func)) this.onPlayer?.(who);
    let entry: { bell: number; forBot?: boolean } | null = null;
    try {
      if (outdated(func)) return { success: false, error: OUTDATED, code: "OLD_CONTRACT" };
      const into = entryOf(func, this.isBot);
      const start = into && !("bell" in into) ? await this.bells.start(into.kind, into.id) : null;
      entry = into && "bell" in into ? into : start === null ? null : { bell: start };
      const late = entry && tooClose(entry, await this.bells.now());
      if (late) return { success: false, error: late, code: "BELL_TOO_CLOSE" };
      const ties = await this.still?.(func);
      if (ties) return { success: false, error: ties, code: "HARDLY_MOVES" };
    } catch (e) {
      if (e instanceof AgonError && e.name_ === "BadCall") return { success: false, error: e.message, code: "INVALID_PARAMS" };
      return { success: false, error: "Stellar testnet isn't answering, so this couldn't be checked. Nothing was sent. Try again in a moment.", code: "FUNDING_FAILED" };
    }
    const slow = this.tooMuch(func.type === "hostFunctionTypeInvokeContract" ? "send" : "account", visitor);
    if (slow) return slow;
    // Last, because it counts: from here on the call is sent, or its count is given back.
    const play = this.plays?.(func, auth);
    if (play && "no" in play) return { success: false, error: play.no, code: "PLAY_LIMIT" };
    let meta: xdr.TransactionMeta | undefined;
    const r = await this.sponsor(Operation.invokeHostFunction({ func, auth }), visitor, entry, (m) => (meta = m));
    if (r.code === "UNCONFIRMED") play?.unsure(r.data!.hash);
    else if (!r.success) play?.undo();
    else if (named && whose && this.signed(meta, whose, named, r.data!.hash)) this.named?.(whose, named, r.data!.hash);
    return r;
  }

  /** Whether the call that went through needed this account's signature, so that testnet checked it. If that can't be read, no. */
  private signed(meta: xdr.TransactionMeta | undefined, who: string, named: Named, hash: string): boolean {
    try {
      return usedName(meta, who, named);
    } catch (e) {
      console.error(`[relay] no name kept for ${who}: ${hash} went through, but ${(e as Error).message}`);
      return false;
    }
  }

  /** A few test XLM for a new account, once, when Friendbot can't give it any. They come out of the visitor's allowance too. */
  async welcome(address: string, visitor: string): Promise<RelayResult> {
    const no = (error: string): RelayResult => ({ success: false, error, code: "NO_WELCOME" });
    if (!StrKey.isValidContract(address)) return no("Only a player's account can ask for test XLM.");
    if (this.welcomed.has(address)) return no("This account already had its test XLM from us.");
    const amount = xlmToStroops(WELCOME);
    if (this.allowance.left(visitor) < amount) return no(SPENT);
    const slow = this.tooMuch("account", visitor);
    if (slow) return slow;
    this.welcomed.add(address);
    try {
      if ((await xlmBalance(address)) > 0n) return no("This account has test XLM already.");
      const r = await this.sponsor(new Contract(TESTNET.xlm).call("transfer", new Address(this.kp.publicKey()).toScVal(), new Address(address).toScVal(), nativeToScVal(amount, { type: "i128" })), visitor);
      if (r.success) this.allowance.add(visitor, amount);
      else if (r.code !== "UNCONFIRMED") this.welcomed.delete(address);
      return r;
    } catch (e) {
      this.welcomed.delete(address);
      return no((e as Error).message.slice(0, 200));
    }
  }

  private tooMuch(what: "send" | "account", visitor: string): RelayResult | null {
    const all = [...this.waiting.values()].reduce((n, x) => n + x, 0);
    if (all >= MOST_WAITING.all || (this.waiting.get(visitor) ?? 0) >= MOST_WAITING.visitor) return { success: false, error: "A lot is being sent right now. Nothing of yours was. Try again in a minute.", code: "BUSY" };
    const why = this.often?.(what, visitor);
    return why ? { success: false, error: why, code: "SLOW_DOWN" } : null;
  }

  /**
   * Pays for one contract call out of a visitor's allowance. An `entry` into a fight isn't paid for once its bell is too
   * close. `changed` is given what the call changed in the ledger, if it went through.
   */
  sponsor(op: xdr.Operation, visitor: string, entry: { bell: number; forBot?: boolean } | null = null, changed?: (meta: xdr.TransactionMeta) => void): Promise<RelayResult> {
    this.waiting.set(visitor, (this.waiting.get(visitor) ?? 0) + 1);
    const gone = () => {
      const n = this.waiting.get(visitor)! - 1;
      if (n) this.waiting.set(visitor, n);
      else this.waiting.delete(visitor);
    };
    return this.serial(async () => {
      const first = await this.submit(op, visitor, entry, changed);
      // Two fights opened in the same ledger want the same number, and the second fails. Its signatures are still
      // unspent, so simulating again with the next number is safe and saves the player a second passkey prompt.
      // A call that failed over its rent has had its second try already, inside `pay`.
      if (first.result.data?.status !== "FAILED" || first.resent) return first.result;
      const second = await this.submit(op, visitor, entry, changed);
      return second.result.data?.status === "FAILED" && !second.resent ? { ...second.result, error: FASTER } : second.result;
    }).finally(gone);
  }

  private async submit(op: xdr.Operation, visitor: string, entry: { bell: number; forBot?: boolean } | null, changed?: (meta: xdr.TransactionMeta) => void): Promise<{ result: RelayResult; resent?: boolean }> {
    const make = async () => {
      // Again when its turn comes, and before every new try: it may have waited behind other calls.
      const late = entry && tooClose(entry, await this.bells.now());
      if (late) throw new AgonError(late, undefined, "BellTooClose");
      const tx = new TransactionBuilder(await this.server.getAccount(this.kp.publicKey()), { fee: INCLUSION_FEE.toString(), networkPassphrase: TESTNET.passphrase })
        .addOperation(op)
        .setTimeout(60)
        .build();
      const sim = await patient(() => this.server.simulateTransaction(tx));
      if (rpc.Api.isSimulationError(sim)) throw new AgonError(sim.error, undefined, "SimulationFailed");
      if (BigInt(sim.minResourceFee) > this.allowance.left(visitor)) throw new AgonError(SPENT, undefined, "VisitorLimit");
      return { tx, sim };
    };
    try {
      const { hash, got, resent } = await pay(this.server, this.kp, make, { onTopUp: (busy) => (this.toppingUp = busy), onCharged: (fee) => this.allowance.add(visitor, fee) });
      if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) return { result: { success: false, error: `transaction ${got.status}: ${hash}`, code: "ONCHAIN_FAILED", data: { hash, status: got.status } }, resent };
      changed?.(got.resultMetaXdr);
      return { result: { success: true, data: { hash, status: "SUCCESS", ledger: got.ledger } } };
    } catch (e) {
      // It may still land, so it must not be sent a second time as a new transaction.
      if (e instanceof SentError) return { result: { success: false, error: e.message, code: "UNCONFIRMED", data: { hash: e.hash, status: "UNKNOWN" } } };
      if (e instanceof AgonError) return { result: { success: false, error: e.message, code: CODES[e.name_ ?? ""] ?? "FUNDING_FAILED" } };
      return { result: { success: false, error: `send failed: ${(e as Error).message.slice(0, 600)}`, code: "ONCHAIN_FAILED" } };
    }
  }
}

/** The relay paid for both tries, and a call that fails on chain moves nobody's stake. */
export const FASTER = "Somebody else was faster, twice. Nothing of yours was spent. Try again.";
/** Starts like TOO_DEAR, so the app answers it the same way. */
const SPENT = `${TOO_DEAR}: you have used today's free fees on this server. Nothing was sent.`;
const CODES: Record<string, string> = { SimulationFailed: "SIMULATION_FAILED", FeeTooHigh: "FEE_LIMIT_EXCEEDED", VisitorLimit: "VISITOR_LIMIT", BellTooClose: "BELL_TOO_CLOSE" };
