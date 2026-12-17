/** Native shapes of the contract types, as the JS contract client returns them. */
export interface Market {
  feed: number;
  symbol: string;
}
export interface Side {
  market: Market;
  up: boolean;
}
type Tag<T extends string> = { tag: T; values?: unknown };

export type ClashStatus = "Open" | "Matched" | "Settled" | "Refunded" | "Cancelled";
export interface Clash {
  id: bigint;
  creator: string;
  a: Side;
  b: Side;
  b_open: boolean;
  invited?: string | null;
  joiner?: string | null;
  stake: bigint;
  start_ts: bigint;
  rounds: number;
  created_at: bigint;
  status: Tag<ClashStatus>;
  a_start: bigint;
  a_end: bigint;
  b_start: bigint;
  b_end: bigint;
  a_score: bigint;
  b_score: bigint;
  winner?: string | null;
  stale: boolean;
  settled_at: bigint;
}

export interface FighterStats {
  fights: number;
  wins: number;
  losses: number;
  draws: number;
  staked: bigint;
  returned: bigint;
}

export interface Room {
  id: number;
  creator: string;
  name: string;
  market: Market;
  period: bigint;
  created_at: bigint;
}
export type RoundStatus = "Open" | "Settled" | "Refunded";
export interface Round {
  room: number;
  lock_ts: bigint;
  up_pool: bigint;
  down_pool: bigint;
  bettors: string[];
  status: Tag<RoundStatus>;
  start_price: bigint;
  end_price: bigint;
  outcome: number;
  stale: boolean;
}
export interface Bet {
  up: boolean;
  amount: bigint;
  payout: bigint;
}
export interface RoomStats {
  rounds: number;
  wins: number;
  staked: bigint;
  returned: bigint;
}
export interface Standing {
  player: string;
  stats: RoomStats;
}

export type RoyaleStatus = "Open" | "Live" | "Finished" | "Cancelled" | "Void";
export interface Entry {
  player: string;
  slot: number;
  picked: boolean;
  start_price: bigint;
  last_price: bigint;
  score: bigint;
  out_round: number;
  place: number;
}
export interface Royale {
  id: bigint;
  creator: string;
  stake: bigint;
  start_ts: bigint;
  max_players: number;
  pool: Market[];
  entries: Entry[];
  status: Tag<RoyaleStatus>;
  commit_id: bigint;
  draw_round: bigint;
  seed: Uint8Array;
  round: number;
  winner?: string | null;
}
export interface RoyaleStats {
  played: number;
  wins: number;
  staked: bigint;
  returned: bigint;
}

export interface PricePoint {
  price: bigint;
  timestamp: bigint;
}

export const UNDEALT = 4294967295;
