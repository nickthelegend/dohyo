/**
 * Where a squad's votes wait for two signatures. Every signature is checked before it counts: a wrong one changes
 * nothing, so a stranger can't fill a vote with rubbish, and can't make a house bot sign.
 */
import { randomUUID } from "node:crypto";
import { xdr, type Keypair } from "@stellar/stellar-sdk";
import type { RelayResult } from "./relay.ts";
import { refuse } from "./social/errors.ts";
import { THRESHOLD, WRONG, addedSignature, botFollows, rulesOf, signWithKey, unsigned, voteKind, withSignature, type VaultSquad } from "./squads.ts";
import type { Proposal, Store, Vote } from "./store.ts";

/** How long a vote's signatures are good for, in ledgers of 5 seconds: an hour. Afterwards the network refuses them. */
const OPEN_FOR = 720;
const TOO_OLD = "A vote's signatures are good for an hour, and that is over. Propose it again.";

export interface InboxSetup {
  store: Store;
  /** From testnet: the squad, whether its vault takes a signature, and the ledger now. */
  squad(id: string): Promise<VaultSquad | null>;
  accepts(vault: string, signer: string, digest: Uint8Array, signature: Uint8Array): Promise<boolean>;
  ledger(): Promise<number>;
  /** What the call does, in words. */
  describe(auth: string): string;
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
  }
  private all() {
    return this.o.store.data.proposals;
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
    if (!s.members.includes(who)) refuse("NOT_ALLOWED", "Only this squad's three keyholders can do that.");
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
    if (vote.otherAuth?.length || !voteKind(String(vote.func), entry, squad.vault)) refuse("BAD_INPUT", "A squad can vote here on fights and on sending XLM from its vault. This is something else.");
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
      checked: true,
      status: "collecting",
      createdBy: who,
      createdAt: Date.now(),
    };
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
      const { signer, signature, digest } = addedSignature(v, sent);
      const owner = squad.keys.get(signer) ?? refuse("NOT_ALLOWED", "That key has no seat in this squad.");
      if (owner !== who) refuse("NOT_ALLOWED", "That is another member's key. Sign with your own.");
      if (!(await this.ask(() => this.o.accepts(squad.vault, signer, digest, signature)))) refuse("BAD_SIGNATURE", WRONG);
      open(); // the bell may have ended it meanwhile
      v.auth = await withSignature(v, signer, signature);
      v.signers.push(who);

      const bot = v.signers.length < THRESHOLD ? this.o.bot(squad.members) : undefined;
      const people = squad.members.filter((a) => !this.o.isHouse(a));
      const kind = voteKind(v.func, xdr.SorobanAuthorizationEntry.fromXDR(v.auth, "base64"), squad.vault);
      if (bot && kind && botFollows(kind, people, v.signers)) {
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
