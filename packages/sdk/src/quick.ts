/**
 * The quick bout (contracts/quick, docs/QUICK.md). Two players put in the same stake and each picks a coin. Only then
 * does a drand round get fixed, whose number draws five real minutes of the last day and whether the bigger rise or the
 * bigger fall wins them. It is 50:50 for every pick, and it counts for no season.
 *
 * A bout is named by who opened it and that player's own count: there is no number all players share.
 */
import { Handle, contractId } from "./chain.js";
import { DEPLOYMENT } from "./sets.js";
import { roundTime } from "./drand.js";

/** What can be picked. The contract was made with this list and keeps it: the coins whose minutes an exchange shows. */
export const QUICK_COINS = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "DOT", "LINK", "ATOM", "UNI"] as const;
export const QUICK_MIN_STAKE = 1_000_000n;

export type QuickStatus = "Open" | "Matched" | "Won" | "Even" | "NoPrice" | "NoNumber" | "TooLate" | "TakenBack";
/** The contract's record, field by field. */
export interface QuickBout {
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
  status: { tag: QuickStatus } | QuickStatus;
  opened_at: bigint;
  joined_at: bigint;
  /** The last bell of the day the minutes were drawn from. */
  day_end: bigint;
  /** The drand round that decides, 10 to 12 seconds after the join. */
  draw_round: bigint;
  number: Uint8Array;
  /** The first of the drawn five minutes, 0 until drawn. */
  start_ts: bigint;
  /** True: the bigger rise wins. False: the bigger fall. */
  rise: boolean;
  a_start: bigint;
  a_end: bigint;
  b_start: bigint;
  b_end: bigint;
  /** How far each went in the drawn direction, 1e9 = 100%. The higher one wins, in a rise and in a fall. */
  a_score: bigint;
  b_score: bigint;
  winner?: string;
  over_at: bigint;
  owed: string[];
}

/** Whether there is a quick bout on testnet at all. */
export const hasQuick = () => !!DEPLOYMENT.quick;
/** When drand publishes the number of a matched bout, in unix seconds. */
export const numberAt = (b: Pick<QuickBout, "draw_round">) => roundTime(Number(b.draw_round));

export class QuickApi {
  readonly h: Handle;
  constructor(source?: string, id: string = contractId("quick")) {
    this.h = new Handle("quick", id, source);
  }
  get(opener: string, n: number) {
    return this.h.read<QuickBout>("get", { opener, n });
  }
  /** How many this player has opened. Only the last one can still be open. */
  opened(player: string) {
    return this.h.read<number>("opened", { player });
  }
  /** The bouts this player has opened, newest first, at most 25. */
  boutsOf(player: string, before = 0, limit = 10) {
    return this.h.read<QuickBout[]>("bouts_of", { player, before, limit });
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
  /** `signature`: drand's uncompressed 96-byte G1 signature for the draw round, if the beacon doesn't have the round yet. */
  finish(opener: string, n: number, signature?: Uint8Array) {
    return this.h.build("finish", { opener, n, signature: signature ? Buffer.from(signature) : undefined });
  }
}
