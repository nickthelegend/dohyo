/**
 * The Live bout (contracts/live, docs/LIVE.md). Two players each pick a coin and put in the same stake. Once both picks are
 * on Stellar, the coins race for 60 seconds on live exchange prices, and the one that did better wins both stakes.
 *
 * Three reporters sign every second what their exchange shows. Nobody sends that to Stellar. Whoever finishes a bout
 * brings the signed prices of its first and its last second, and the contract checks them. What moves the ring on the page
 * are the same signed prices, worked out in the same way.
 */
import { Keypair, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { Handle, contractId } from "./chain.js";
import { DEPLOYMENT } from "./sets.js";
import { TESTNET } from "./network.js";
import { bytesToHex, hexToBytes } from "./drand.js";
import { statusOf } from "./agon.js";

/** What can be picked. The contract was made with this list and keeps it. */
export const LIVE_COINS = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "DOT", "LINK", "UNI"] as const;
/** Who signs, by the exchange each one watches, in the contract's order. */
export const LIVE_EXCHANGES = ["KRAKEN", "OKX", "GATE"] as const;
export type LiveExchange = (typeof LIVE_EXCHANGES)[number];
/** The contract's own numbers, in seconds (contracts/live/src/lib.rs says why each is what it is). A race begins and ends at a `tick`. */
export const LIVE = { length: 60, tick: 2, lead: 10, ahead: 10, allThree: 60, tooLate: 3_600 } as const;

export type LiveStatus = "Open" | "Matched" | "Won" | "Even" | "NoPrice" | "TooLate" | "TakenBack";
/** What one exchange showed at both ends of a race. Prices have 14 decimals. */
export interface LiveSeen {
  name: string;
  a_start: bigint;
  a_end: bigint;
  b_start: bigint;
  b_end: bigint;
}
/** The contract's record, field by field. */
export interface LiveBout {
  /** Who opened it. */
  a: string;
  /** That player's own count, from 1. */
  n: number;
  a_coin: string;
  b?: string;
  b_coin?: string;
  /** What each of the two put in, in stroops. */
  stake: bigint;
  /** Read it with `statusOf`. */
  status: { tag: LiveStatus } | LiveStatus;
  opened_at: bigint;
  joined_at: bigint;
  /** The first and the last second of the race. 0 until somebody joins. */
  start_ts: bigint;
  end_ts: bigint;
  /** What decided: every exchange that had both coins at both ends. */
  seen: LiveSeen[];
  /** How far each coin went, 1e9 = 100%. The higher one wins. */
  a_score: bigint;
  b_score: bigint;
  winner?: string;
  over_at: bigint;
  owed: string[];
}

const BIG = ["stake", "opened_at", "joined_at", "start_ts", "end_ts", "a_score", "b_score", "over_at"] as const;
const ENDS = ["a_start", "a_end", "b_start", "b_end"] as const;
/** A bout as JSON carries it: every i128 and u64 as text. */
export type LiveWire = { [K in keyof LiveBout]: LiveBout[K] extends bigint ? string : K extends "status" ? LiveStatus : K extends "seen" ? (Record<(typeof ENDS)[number], string> & { name: string })[] : LiveBout[K] };
export function liveToWire(b: LiveBout): LiveWire {
  return {
    ...b, ...Object.fromEntries(BIG.map((k) => [k, String(b[k])])), status: statusOf(b.status),
    seen: b.seen.map((s) => ({ name: s.name, ...Object.fromEntries(ENDS.map((k) => [k, String(s[k])])) })),
  } as unknown as LiveWire;
}
export function liveFromWire(w: LiveWire): LiveBout {
  return {
    ...w, ...Object.fromEntries(BIG.map((k) => [k, BigInt(w[k])])),
    seen: w.seen.map((s) => ({ name: s.name, ...Object.fromEntries(ENDS.map((k) => [k, BigInt(s[k])])) })),
  } as unknown as LiveBout;
}

/** Whether there is a Live bout on testnet at all. */
export const hasLive = () => !!DEPLOYMENT.live;

/* ------------------------------ the signed prices ------------------------------ */

/** Our reporters sign this often, in seconds. The contract asks for every second one at most: the others are for watching. */
export const TICKS_EVERY = 1;

/** Prices in dollars with 14 decimals, by coin. */
export type Shown = Record<string, bigint>;
export interface Report {
  /** The reporter's place in the contract's list. */
  by: number;
  /** A coin that isn't here had no price on that exchange. */
  prices: Shown;
  /** ed25519 over `tickMessage`, in hex. */
  sig: string;
}
/** The reports of one second. */
export interface Tick {
  at: number;
  reports: Report[];
}
export interface TickWire {
  at: number;
  reports: { by: number; prices: Record<string, string>; sig: string }[];
}
export const tickToWire = (t: Tick): TickWire => ({ at: t.at, reports: t.reports.map((r) => ({ ...r, prices: Object.fromEntries(Object.entries(r.prices).map(([c, p]) => [c, String(p)])) })) });
export const tickFromWire = (t: TickWire): Tick => ({ at: t.at, reports: t.reports.map((r) => ({ ...r, prices: Object.fromEntries(Object.entries(r.prices).map(([c, p]) => [c, BigInt(p)])) })) });

/** Soroban keeps a map sorted by its keys, and a signature covers every byte of it. */
const sorted = (prices: Shown) => Object.entries(prices).sort(([a], [b]) => (a < b ? -1 : 1));

/** What a reporter signs: for which network and contract, which second, and every price. */
export function tickMessage(contract: string, at: number, prices: Shown): Uint8Array {
  const map = sorted(prices).map(([coin, p]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(coin), val: nativeToScVal(p, { type: "i128" }) }));
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("dohyo_tick"),
    nativeToScVal(hash(Buffer.from(TESTNET.passphrase)), { type: "bytes" }),
    nativeToScVal(contract, { type: "address" }),
    nativeToScVal(BigInt(at), { type: "u64" }),
    xdr.ScVal.scvMap(map),
  ]).toXDR();
}
export const signReport = (contract: string, key: Keypair, by: number, at: number, prices: Shown): Report => ({ by, prices, sig: bytesToHex(key.sign(Buffer.from(tickMessage(contract, at, prices)))) });

export interface Reporter {
  name: string;
  /** The ed25519 public key. */
  key: Uint8Array;
}
/** Whether every report of a tick was signed by the reporter it names, for this contract. */
export function tickIsSigned(contract: string, who: Reporter[], t: Tick): boolean {
  return t.reports.every((r) => {
    const reporter = who[r.by];
    if (!reporter) return false;
    const key = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(reporter.key)));
    return key.verify(Buffer.from(tickMessage(contract, t.at, r.prices)), Buffer.from(hexToBytes(r.sig)));
  });
}

/* ------------------------------ who is ahead ------------------------------ */

const SCALE = 1_000_000_000n;
const MAX_PRICE = 10n ** 23n;
const moved = (start: bigint, end: bigint) => ((end - start) * SCALE) / start;
/** The middle one of three, or halfway between two. */
function middle(m: bigint[]): bigint {
  const s = [...m].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  return s.length === 2 ? (s[0] + s[1]) / 2n : s[1];
}
/** Both scores from what the exchanges showed, or null with fewer than two of them. The same sum as in the contract. */
export function scoresOf(seen: LiveSeen[]): { a: bigint; b: bigint } | null {
  if (seen.length < 2) return null;
  return { a: middle(seen.map((s) => moved(s.a_start, s.a_end))), b: middle(seen.map((s) => moved(s.b_start, s.b_end))) };
}
/** Every exchange that has both coins at both of these seconds. */
export function seenIn(first: Tick, last: Tick, a: string, b: string): LiveSeen[] {
  const at = (t: Tick, by: number, coin: string) => {
    const p = t.reports.find((r) => r.by === by)?.prices[coin];
    return p !== undefined && p > 0n && p <= MAX_PRICE ? p : null;
  };
  return LIVE_EXCHANGES.flatMap((name, by) => {
    const [a_start, a_end, b_start, b_end] = [at(first, by, a), at(last, by, a), at(first, by, b), at(last, by, b)];
    return a_start && a_end && b_start && b_end ? [{ name, a_start, a_end, b_start, b_end }] : [];
  });
}
/** How a race between two coins stands at one second: what the contract would say if it ended there. */
export const raceAt = (first: Tick, now: Tick, a: string, b: string) => scoresOf(seenIn(first, now, a, b));

/** How far one coin went between two seconds on the exchanges that have it at both, or null with fewer than two. */
export function moveOf(first: Tick, last: Tick, coin: string): bigint | null {
  return scoresOf(seenIn(first, last, coin, coin))?.a ?? null;
}
/** What a coin costs, for showing it: the middle of the exchanges. Never used to decide anything. */
export function priceIn(t: Tick, coin: string): number | null {
  const p = t.reports.map((r) => r.prices[coin]).filter((x): x is bigint => !!x && x > 0n).map((x) => Number(x) / 1e14).sort((x, y) => x - y);
  return p.length < 2 ? null : p.length === 2 ? (p[0] + p[1]) / 2 : p[1];
}

/* ------------------------------ the contract ------------------------------ */

const toContract = (t: Tick) => ({ at: BigInt(t.at), reports: t.reports.map((r) => ({ by: r.by, prices: new Map(sorted(r.prices)), sig: Buffer.from(hexToBytes(r.sig)) })) });

export class LiveApi {
  readonly h: Handle;
  constructor(source?: string, id: string = contractId("live")) {
    this.h = new Handle("live", id, source);
  }
  get(opener: string, n: number) {
    return this.h.read<LiveBout>("get", { opener, n });
  }
  /** How many this player has opened. Only the last one can still be open. */
  opened(player: string) {
    return this.h.read<number>("opened", { player });
  }
  /** The bouts this player has opened, newest first, at most 25. */
  boutsOf(player: string, before = 0, limit = 10) {
    return this.h.read<LiveBout[]>("bouts_of", { player, before, limit });
  }
  /** Who signs the prices. Fixed for the life of the contract. */
  reporters() {
    return this.h.read<Reporter[]>("reporters", {});
  }
  open(player: string, coin: string, stake: bigint) {
    return this.h.build("open", { player, coin, stake });
  }
  join(opener: string, n: number, player: string, coin: string) {
    return this.h.build("join", { opener, n, player, coin });
  }
  takeBack(player: string) {
    return this.h.build("take_back", { player });
  }
  /** `first` and `last`: the signed prices of the bout's `start_ts` and `end_ts`. Anybody may send it. */
  finish(opener: string, n: number, first: Tick, last: Tick) {
    return this.h.build("finish", { opener, n, first: toContract(first), last: toContract(last) });
  }
  /** Both stakes back, from an hour after the end. Anybody may send it. */
  callOff(opener: string, n: number) {
    return this.h.build("call_off", { opener, n });
  }
}
