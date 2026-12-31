/**
 * Where a squad's votes wait for two signatures. Every signature is checked before it counts: a wrong one changes
 * nothing, so a stranger can't fill a vote with rubbish, and can't make a house bot sign.
 */
import { randomUUID } from "node:crypto";
import { xdr, type Keypair } from "@stellar/stellar-sdk";
import { OUTDATED, outdated, voteDeadline } from "./bells.ts";
import type { RelayResult } from "./relay.ts";
import { refuse } from "./social/errors.ts";
import { botSpent } from "@dohyo/sdk";
import { THRESHOLD, WRONG, addedSignature, botFollows, isPasskey, paysSeat, memberSeats, rulesOf, signatures, signWithKey, stakeOf, tooBig, unsigned, voteKind, withSignature, type VaultSquad } from "./squads.ts";
import type { Proposal, Store, Vote } from "./store.ts";

/** How long a vote's signatures are good for, in ledgers of 5 seconds: an hour. Afterwards the network refuses them. */
const OPEN_FOR = 720;
const PAYOUT_ONLY = "Two of our bots: old squad. Use your passkey to pay your seat wallet.";
const TOO_OLD = "Vote expired";

export interface InboxSetup {
  store: Store;
  /** From testnet: the squad, whether its vault takes a signature, and the ledger now. */
  squad(id: string): Promise<VaultSquad | null>;
  accepts(vault: string, signer: string, digest: Uint8Array, signature: Uint8Array): Promise<boolean>;
  ledger(): Promise<number>;
  deadline?: typeof voteDeadline;
  /** What a vault holds, in stroops. */
  balance(vault: string): Promise<bigint>;
  /** What the call does, in words. */
  describe(auth: string): string;
  /** Why a fight on this coin would only tie, or null (still.ts). */
  still(func: xdr.HostFunction): Promise<string | null>;
  relay(call: { func: string; auth: string[] }, visitor: string): Promise<RelayResult>;
  isHouse(address: string): boolean;
  /** The house bot with a seat among these members. */
  bot(members: string[]): { address: string; kp: Keypair } | undefined;
  /** Told about every vote that was sent, or couldn't be. */
  over(vote: Proposal): void;
}

export class Inbox {
  /** The last thing being done to each vote. */
  private readonly busy = new Map<string, Promise<unknown>>();

  constructor(private readonly o: InboxSetup) {
    // Until Dec 23 2026 a signature was counted without looking at it, so what those votes carry means nothing.
    for (const v of this.all()) if (v.status === "collecting" && !v.checked) Object.assign(v, { status: "failed", error: "This vote is from before signatures were checked. Propose it again." });
    // A vote from before a change of contracts that would begin a fight on the earlier one: nobody sends that any more.
    for (const v of this.all()) if (v.status === "collecting" && outdated(xdr.HostFunction.fromXDR(v.func, "base64"))) Object.assign(v, { status: "failed", error: "Dohyo moved to new contracts after this vote was made. Propose it again." });
  }
  private all() {
    return this.o.store.data.proposals;
  }

  /** Also review old votes from disk and single votes opened directly from chat. */
  async review(v: Proposal) {
    if (v.status !== "collecting") return v;
    if (v.deadline !== undefined && Date.now() / 1000 >= v.deadline) {
      this.drop(v.id, TOO_OLD);
      return v;
    }
    const func = xdr.HostFunction.fromXDR(v.func, "base64");
    v.deadline = await this.ask(() => (this.o.deadline ?? voteDeadline)(func));
    if ((v.deadline !== undefined && Date.now() / 1000 >= v.deadline) || Date.now() - v.createdAt > OPEN_FOR * 5_000) this.drop(v.id, TOO_OLD);
    return v;
  }

  /** A squad's votes, newest first. */
  list(squad: string): Proposal[] {
    for (const v of this.all()) if (v.squad === squad && v.status === "collecting" && Date.now() - v.createdAt > OPEN_FOR * 5_000) this.drop(v.id, TOO_OLD);
    return this.all().filter((v) => v.squad === squad).slice(-30).reverse();
  }
  get(squad: string, id: string): Proposal {
    return this.all().find((v) => v.id === id && v.squad === squad) ?? refuse("NOT_FOUND", "There is no such vote.");
  }

  /** The squad somebody acts for. Refuses everybody without a seat. */
  async squadOf(id: string, who: string): Promise<VaultSquad> {
    const s = (await this.ask(() => this.o.squad(id))) ?? refuse("NOT_FOUND", `There is no squad #${id}.`);
    if (!this.seats(s).includes(who) || who === s.second?.address) refuse("NOT_ALLOWED", "Sign in with your squad account.");
    if (!s.vault) refuse("NOT_ALLOWED", "This squad has no vault yet. It opens with the third seat.");
    return s;
  }
  private async ask<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      console.error("[votes] couldn't ask testnet:", (e as Error).message?.slice(0, 200));
      return refuse("CHAIN_DOWN", "Stellar testnet isn't answering, so this couldn't be checked and nothing was done. Try again in a moment.", { retryAfter: 5 });
    }
  }

  private seats(squad: VaultSquad): string[] {
    return memberSeats(squad, this.o.isHouse);
  }
  /** Check both at proposal and at signing, including votes saved before the one-bot limit. */
  private payoutOnly(squad: VaultSquad, who: string, kind: string | null, entry: xdr.SorobanAuthorizationEntry): boolean {
    const seats = this.seats(squad);
    if (seats.length >= THRESHOLD) return false;
    if (seats.length !== 1 || seats[0] !== who || kind !== "payment" || !paysSeat(entry, who)) refuse("NOT_ALLOWED", PAYOUT_ONLY);
    if (!this.o.bot(squad.members)) refuse("NOT_ALLOWED", "Open this squad on the server that seated its bots.");
    return true;
  }
  /**
   * Why a bot in this squad leaves a stake to two member keys. It reads the vault from testnet, and what the bots followed
   * today only when it is called: between that and noting the next one nothing else may run.
   */
  private async limit(squad: VaultSquad): Promise<(stake: bigint) => string | undefined> {
    if (!this.o.bot(squad.members)) return () => undefined;
    const held = await this.o.balance(squad.vault);
    return (stake) => tooBig(stake, held, botSpent(this.all().filter((v) => v.squad === squad.id)));
  }
  /** Whether a bot would sign for this stake after one person. */
  async quick(squad: VaultSquad, stake: bigint): Promise<boolean> {
    return this.seats(squad).length >= THRESHOLD && !!this.o.bot(squad.members) && !(await this.limit(squad))(stake);
  }

  /** A member puts a call by the vault to the vote. Only the calls this app makes: a fight, or XLM for somebody. */
  async propose(id: string, who: string, vote: Partial<Vote>): Promise<Proposal> {
    const squad = await this.squadOf(id, who);
    return this.add(squad, who, vote);
  }
  /** The same for a vote this server made itself, whose words are its own. */
  async add(squad: VaultSquad, who: string, vote: Partial<Vote>, words?: string): Promise<Proposal> {
    let entry: xdr.SorobanAuthorizationEntry;
    try {
      entry = xdr.SorobanAuthorizationEntry.fromXDR(String(vote.auth), "base64");
    } catch {
      return refuse("BAD_INPUT", "That isn't a call by this squad's vault.");
    }
    const kind = voteKind(String(vote.func), entry, squad.vault);
    if (vote.otherAuth?.length || !kind) refuse("BAD_INPUT", "A squad can vote here on fights and on sending XLM from its vault. This is something else.");
    this.payoutOnly(squad, who, kind, entry);
    const func = xdr.HostFunction.fromXDR(String(vote.func), "base64");
    if (outdated(func)) refuse("BAD_INPUT", OUTDATED);
    const ties = kind === "fight" ? await this.ask(() => this.o.still(func)) : null;
    if (ties) refuse("BAD_INPUT", ties);
    const big = kind === "fight" ? await this.ask(() => this.limit(squad)) : null;
    const auth = unsigned(entry);
    const pr: Proposal = {
      id: randomUUID().slice(0, 8),
      squad: squad.id,
      // Never the proposer's own words: "lunch money" on a call that empties the vault would be a trap.
      summary: words ?? this.o.describe(auth),
      func: String(vote.func),
      auth,
      contextRuleIds: rulesOf(entry),
      expiration: (await this.ask(() => this.o.ledger())) + OPEN_FOR,
      signers: [],
      needsTwo: big?.(stakeOf(entry)!),
      checked: true,
      status: "collecting",
      createdBy: who,
      createdAt: Date.now(),
    };
    if (kind === "fight") pr.deadline = await this.ask(() => (this.o.deadline ?? voteDeadline)(func));
    if (pr.deadline !== undefined && Date.now() / 1000 >= pr.deadline) {
      pr.status = "failed";
      pr.error = TOO_OLD;
    }
    this.all().push(pr);
    this.o.store.save();
    return pr;
  }

  /** Ends a vote that can't be sent any more. */
  drop(id: string, why: string) {
    const v = this.all().find((x) => x.id === id);
    if (v?.status !== "collecting") return;
    Object.assign(v, { status: "failed", error: why });
    this.o.store.save();
  }

  /** A member adds their signature. A house bot in the squad may follow, and with two signatures the call is sent. */
  async sign(id: string, vote: string, who: string, sent: string, visitor: string): Promise<Proposal> {
    const squad = await this.squadOf(id, who);
    // One at a time: two people signing in the same second must not send it twice.
    return this.alone(vote, async () => {
      const v = this.get(id, vote);
      const open = () => v.status === "collecting" || refuse("NOT_ALLOWED", v.status === "submitted" ? "This vote went through already." : `This vote is over: ${v.error ?? "it failed"}`);
      open();
      // By the ledger, which has the last word. Nobody's signature is taken, and no bot signs, for what can't be sent.
      if ((await this.ask(() => this.o.ledger())) + 2 >= v.expiration) this.drop(v.id, TOO_OLD);
      open();
      await this.review(v);
      open();
      const { signer, signature, digest } = addedSignature(v, sent);
      const owner = squad.keys.get(signer) ?? refuse("NOT_ALLOWED", "That key has no seat in this squad.");
      if (owner === squad.second?.address) {
        // The name marks a seat, never authority. Require the checked founder signature on this very vote.
        const first = [...signatures(v.auth).keys()];
        if (squad.second.founder !== who || !this.seats(squad).includes(owner) || isPasskey(signer) ||
            !v.checked || v.signers.length !== 1 || v.signers[0] !== who ||
            first.length !== 1 || squad.keys.get(first[0]) !== who || !isPasskey(first[0])) {
          refuse("NOT_ALLOWED", "Sign this vote with your passkey first.");
        }
      } else if (owner !== who) refuse("NOT_ALLOWED", "That is another member's key. Sign with your own.");
      if (!(await this.ask(() => this.o.accepts(squad.vault, signer, digest, signature)))) refuse("BAD_SIGNATURE", WRONG);
      const entry = xdr.SorobanAuthorizationEntry.fromXDR(v.auth, "base64");
      const kind = voteKind(v.func, entry, squad.vault);
      const payout = this.payoutOnly(squad, who, kind, entry);
      if (payout && (v.createdBy !== who || !isPasskey(signer))) refuse("NOT_ALLOWED", PAYOUT_ONLY);
      const big = kind === "fight" ? await this.ask(() => this.limit(squad)) : null;
      await this.review(v);
      open(); // the bell may have ended it meanwhile
      v.auth = await withSignature(v, signer, signature);
      v.signers.push(owner);

      const bot = v.signers.length < THRESHOLD ? this.o.bot(squad.members) : undefined;
      const stake = kind === "fight" ? stakeOf(entry)! : 0n;
      v.needsTwo = big?.(stake);
      if (bot && kind && (payout || botFollows(kind, this.seats(squad), v.signers, !!v.needsTwo))) {
        // Counted and saved before it signs: what a bot has signed can be sent by anybody who sees it.
        if (kind === "fight") v.followed = { at: Date.now(), stake: String(stake) };
        this.o.store.save();
        v.auth = await signWithKey(v, bot.kp);
        v.signers.push(bot.address);
      }
      if (v.signers.length >= THRESHOLD) {
        const r = await this.o.relay({ func: v.func, auth: [v.auth] }, visitor);
        Object.assign(v, { status: r.success ? "submitted" : "failed", hash: r.data?.hash, error: r.error });
        this.o.over(v);
      }
      this.o.store.save();
      return v;
    });
  }
  private alone<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.busy.get(id) ?? Promise.resolve()).then(fn, fn);
    const done = run.catch(() => undefined).then(() => void (this.busy.get(id) === done && this.busy.delete(id)));
    this.busy.set(id, done);
    return run;
  }
}
