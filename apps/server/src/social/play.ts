/**
 * The limits somebody sets for themselves: the most fights and the most test XLM a day, and a break. The relay asks
 * here before it pays for a call, so they hold in every browser of the account. They are this app's promise, not a
 * lock on the account: a player who pays their own fees can still call the contracts. Only what starts a fight is
 * ever refused, so nobody's XLM gets stuck behind a limit.
 *
 * Making it stricter counts at once. Loosening it, or ending a break early, takes 24 hours.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Address, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { DEPLOYMENT, SOCIAL_LIMITS, TESTNET, credentialAddress, gameAt, playRefusal, type PlayLimits, type SocialActions } from "@dohyo/sdk";
import { only, type Commit } from "./context.ts";
import type { Db } from "./db.ts";
import { refuse } from "./errors.ts";
import type { Fate } from "./facts.ts";

const DAY = 24 * 3_600_000;
const dayOf = (now: number) => Math.floor(now / DAY) * DAY;

/* ------------------------------------------------ what a call starts */

export interface Play {
  who: string;
  /** Stroops. */
  stake: bigint;
}
interface Call {
  contract: string;
  fn: string;
  args: unknown[];
}

/** Calls that put a stake down: whose it is, and where the amount is said. Without one it is what the call transfers. */
const STARTS: Record<string, { who: number; stake?: number }> = {
  "clash open": { who: 0, stake: 3 },
  "clash join": { who: 1 },
  "royale create": { who: 0 },
  "royale join": { who: 1 },
  "rooms bet": { who: 0, stake: 4 },
  "quick open": { who: 0, stake: 2 },
  "quick join": { who: 2 },
  "live open": { who: 0, stake: 2 },
  "live join": { who: 2 },
};
const gameOf = (contract: string) => (contract === DEPLOYMENT.quick ? "quick" : contract === DEPLOYMENT.live ? "live" : gameAt(contract)?.game);

function call(c: xdr.InvokeContractArgs): Call[] {
  const read = (v: xdr.ScVal): unknown => {
    try {
      return scValToNative(v);
    } catch {
      return undefined;
    }
  };
  const one = { contract: Address.fromScAddress(c.contractAddress).toString(), fn: String(c.functionName), args: c.args.map(read) };
  // A smart account can also make a call itself: execute(contract, function, arguments).
  const [contract, fn, args] = one.args;
  return one.fn === "execute" && typeof contract === "string" && Array.isArray(args) ? [one, { contract, fn: String(fn), args }] : [one];
}

/**
 * The fights that a call opens or joins, and whose they are. Only the call itself says so, not the entries that came
 * with it: testnet ignores an entry the call doesn't need, so there can be one for somebody who never signed anything.
 * No contract of ours starts a fight from inside another call.
 */
function startsOf(func: xdr.HostFunction) {
  if (func.type !== "hostFunctionTypeInvokeContract") return [];
  return call(func.invokeContract).flatMap((c) => {
    const start = STARTS[`${gameOf(c.contract)} ${c.fn}`];
    const who = start && c.args[start.who];
    return typeof who === "string" ? [{ c, start, who }] : [];
  });
}
export const playersOf = (func: xdr.HostFunction) => startsOf(func).map((s) => s.who);

/** What a call would start, and the most that its player's own entries let it take. */
export function playsOf(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): Play[] {
  const under = (i: xdr.SorobanAuthorizedInvocation): Call[] => [
    ...(i.function.type === "sorobanAuthorizedFunctionTypeContractFn" ? call(i.function.contractFn) : []),
    ...i.subInvocations.flatMap(under),
  ];
  return startsOf(func).flatMap(({ c, start, who }) => {
    const signed = auth.filter((a) => credentialAddress(a) === who).flatMap((a) => under(a.rootInvocation));
    const paid = signed.filter((s) => s.contract === TESTNET.xlm && s.fn === "transfer" && s.args[0] === who && typeof s.args[2] === "bigint").reduce((n, s) => n + (s.args[2] as bigint), 0n);
    const said = start.stake === undefined ? 0n : c.args[start.stake];
    const stake = typeof said === "bigint" && said > paid ? said : paid;
    // A royale's maker who picks no coin pays nothing and isn't in it.
    return gameOf(c.contract) === "royale" && c.fn === "create" && stake === 0n ? [] : [{ who, stake }];
  });
}

/* ------------------------------------------------ the limits */

interface Row {
  fights: number | null;
  xlm: number | null;
  next_fights: number | null;
  next_fights_at: number | null;
  next_xlm: number | null;
  next_xlm_at: number | null;
  break_until: number | null;
}
const NONE: Row = { fights: null, xlm: null, next_fights: null, next_fights_at: null, next_xlm: null, next_xlm_at: null, break_until: null };
const COLUMNS = Object.keys(NONE) as (keyof Row)[];

/** A row as it stands now: what was asked for a day ago has begun, and a break that is over is gone. */
function asOf(row: Row, now: number): Row {
  const r = { ...row };
  if (r.next_fights_at !== null && r.next_fights_at <= now) Object.assign(r, { fights: r.next_fights, next_fights: null, next_fights_at: null });
  if (r.next_xlm_at !== null && r.next_xlm_at <= now) Object.assign(r, { xlm: r.next_xlm, next_xlm: null, next_xlm_at: null });
  if (r.break_until !== null && r.break_until <= now) r.break_until = null;
  return r;
}
const looser = (to: number | null, than: number | null) => than !== null && (to === null || to > than);

/** What the relay is told. */
export type Answer =
  | { no: string }
  | {
      /** The call surely didn't happen, so it doesn't count. */
      undo(): void;
      /** Nobody can say yet whether it did. It counts until testnet has said. */
      unsure(hash: string): void;
    };
const FREE: Answer = { undo() {}, unsure() {} };

export class PlayBook {
  /**
   * Who has a limit, or until when their break lasts: kept in memory and in a small file beside the database. If the
   * database can't be read, these people are refused, because their limit can't be checked, and nobody else is.
   */
  private readonly known = new Map<string, number | null>();
  private readonly file: string | null;

  constructor(private readonly db: Db | null, dbFile: string) {
    this.file = dbFile === ":memory:" ? null : join(dirname(dbFile), "play-limits.json");
    if (db) {
      for (const r of db.all<Row & { who: string }>(`SELECT who, ${COLUMNS.join(", ")} FROM play_limits`)) this.note(r.who, asOf(r, Date.now()));
      this.write();
      return;
    }
    try {
      if (!this.file || !existsSync(this.file)) throw new Error("there is no such file");
      for (const [who, until] of Object.entries(JSON.parse(readFileSync(this.file, "utf8")) as Record<string, number | null>)) this.known.set(who, until);
      console.error(`[social] PLAY LIMITS can't be checked: the database is closed. ${this.known.size} players who set one can't start fights until it opens.`);
    } catch (e) {
      console.error(`[social] PLAY LIMITS ARE OFF: the database is closed, and ${this.file} can't say who set one (${(e as Error).message}). Nobody is refused.`);
    }
  }
  private note(who: string, r: Row) {
    if (r.fights !== null || r.xlm !== null) this.known.set(who, null);
    else if (r.break_until !== null) this.known.set(who, r.break_until);
    else this.known.delete(who);
  }
  private write() {
    if (!this.file) return;
    const text = JSON.stringify(Object.fromEntries(this.known));
    try {
      if (existsSync(this.file) ? readFileSync(this.file, "utf8") === text : !this.known.size) return;
      writeFileSync(`${this.file}.new`, text);
      renameSync(`${this.file}.new`, this.file);
    } catch (e) {
      console.error(`[social] couldn't write ${this.file}, so play limits would be lost with the database: ${(e as Error).message}`);
    }
  }

  private row(who: string, now: number): Row {
    return asOf(this.db!.get<Row>(`SELECT ${COLUMNS.join(", ")} FROM play_limits WHERE who = ?`, who) ?? NONE, now);
  }
  private save(who: string, r: Row) {
    this.db!.run(
      `INSERT INTO play_limits (who, ${COLUMNS.join(", ")}) VALUES (?, ${COLUMNS.map(() => "?").join(", ")}) ON CONFLICT (who) DO UPDATE SET ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(", ")}`,
      who, ...COLUMNS.map((c) => r[c]),
    );
    this.note(who, r);
    this.write();
  }

  of(who: string, now = Date.now()): PlayLimits {
    const r = this.row(who, now);
    const used = this.db!.get<{ n: number; xlm: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(stake), 0) AS xlm FROM plays WHERE who = ? AND at >= ?", who, dayOf(now))!;
    const text = (n: number | null) => (n === null ? null : String(n));
    return {
      fights: { most: r.fights, today: used.n, next: r.next_fights_at === null ? null : { most: r.next_fights, at: r.next_fights_at } },
      xlm: { most: text(r.xlm), today: String(used.xlm), next: r.next_xlm_at === null ? null : { most: text(r.next_xlm), at: r.next_xlm_at } },
      breakUntil: r.break_until, dayEnds: dayOf(now) + DAY,
    };
  }

  set(viewer: string, b: SocialActions["play.limits"]["in"]): Commit<PlayLimits> {
    only(b, ["fights", "xlm"]);
    if (b.fights === undefined && b.xlm === undefined) refuse("BAD_INPUT", "Say which limit.");
    if (b.fights !== undefined && b.fights !== null && !(Number.isSafeInteger(b.fights) && b.fights >= 0 && b.fights <= SOCIAL_LIMITS.playFights)) refuse("BAD_INPUT", `Choose 0 to ${SOCIAL_LIMITS.playFights} fights a day, or no limit.`);
    if (b.xlm !== undefined && b.xlm !== null && !(typeof b.xlm === "string" && /^\d{1,15}$/.test(b.xlm))) refuse("BAD_INPUT", "Choose an amount of test XLM a day, or no limit.");
    return () => {
      const now = Date.now();
      const r = this.row(viewer, now);
      const set = (what: "fights" | "xlm", to: number | null) => {
        const waits = looser(to, r[what]);
        if (!waits) r[what] = to;
        // Asking again starts the 24 hours again, and a stricter limit takes back a looser one that was waiting.
        Object.assign(r, { [`next_${what}`]: waits ? to : null, [`next_${what}_at`]: waits ? now + DAY : null });
      };
      if (b.fights !== undefined) set("fights", b.fights);
      if (b.xlm !== undefined) set("xlm", b.xlm === null ? null : Number(b.xlm));
      this.save(viewer, r);
      return this.of(viewer, now);
    };
  }

  rest(viewer: string, b: SocialActions["play.break"]["in"]): Commit<PlayLimits> {
    only(b, ["days"]);
    if (![0, 1, 7, 30].includes(b.days)) refuse("BAD_INPUT", "A break is 1, 7 or 30 days, or 0 to end it.");
    return () => {
      const now = Date.now();
      const r = this.row(viewer, now);
      if (b.days) r.break_until = Math.max(r.break_until ?? 0, now + b.days * DAY);
      else if (r.break_until !== null) r.break_until = Math.min(r.break_until, now + DAY);
      this.save(viewer, r);
      return this.of(viewer, now);
    };
  }

  /* ---- what the relay asks ---- */

  /**
   * Counts what a call starts, or says why this app won't start it. Both in one database step and before anything is
   * paid, so two browsers can't both take the last one.
   */
  start(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], now = Date.now()): Answer {
    const plays = playsOf(func, auth);
    if (!plays.length) return FREE;
    const { db } = this;
    try {
      if (!db) throw new Error("the database is closed");
      return db.tx(() => {
        for (const p of plays) {
          const why = playRefusal(this.of(p.who, now), p.stake, "UTC");
          if (why) return { no: why };
        }
        const ids = plays.map((p) => db.insert("INSERT INTO plays (who, at, stake) VALUES (?, ?, ?)", p.who, now, p.stake));
        const each = (sql: string, ...v: (string | number)[]) => careful(() => db.tx(() => ids.forEach((id) => db.run(sql, ...v, id))));
        return { undo: () => each("DELETE FROM plays WHERE id = ?"), unsure: (hash) => each("UPDATE plays SET hash = ?, asked_at = ? WHERE id = ?", hash, Date.now()) };
      });
    } catch (e) {
      const limited = plays.some((p) => this.known.has(p.who) && (this.known.get(p.who) ?? Infinity) > now);
      console.error(`[social] PLAY LIMITS can't be checked (${(e as Error).message}). ${limited ? "Refused" : "Let through"} ${plays.map((p) => p.who).join(", ")}.`);
      return limited ? { no: "You set a play limit, and this app can't check it right now. So it won't start a fight for you until it can. Your XLM is where it was." } : FREE;
    }
  }

  /** Asks testnet about the calls nobody could say anything about, and forgets old days. */
  async check(fate: (hash: string, since: number) => Promise<Fate>) {
    for (const p of this.db!.all<{ id: number; hash: string; asked_at: number }>("SELECT id, hash, asked_at FROM plays WHERE hash IS NOT NULL ORDER BY id LIMIT 20")) {
      const what = await fate(p.hash, p.asked_at);
      if (what === "landed") this.db!.run("UPDATE plays SET hash = NULL WHERE id = ?", p.id);
      else if (what === "failed") this.db!.run("DELETE FROM plays WHERE id = ?", p.id);
    }
  }
  tidy(now = Date.now()) {
    this.db!.run("DELETE FROM plays WHERE at < ?", dayOf(now) - DAY);
  }
}

/** The count stands if it can't be changed: that errs on the strict side. */
function careful(fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error("[social] a play stays counted:", (e as Error).message);
  }
}
