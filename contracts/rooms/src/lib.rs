//! Agon Rooms: a trading room is a parimutuel up/down market on one asset.
//!
//! Every `period` seconds (5, 15 or 60 minutes) a new round locks on an oracle
//! boundary. Players back Up or Down until four minutes before the lock; after the round the
//! contract reads `price(asset, lock)` and `price(asset, lock + period)` from
//! Reflector and splits the whole pool among the winning side, pro rata. No
//! market maker, no house edge. A flat price, a one-sided pool or a stale
//! oracle refunds everyone.
//!
//! Money sits in a room wallet inside this contract: `deposit` pulls XLM
//! once (a passkey signature), then `bet` only moves the internal balance, so
//! a session key scoped to this contract can play rounds without ever being
//! able to send XLM anywhere. `withdraw` pays only the player's own address.
//!
//! Stats (rounds, wins, staked, returned) are kept per room and season on
//! chain; `leaderboard` returns them.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, String, Vec,
};

include!("../../shared/oracle.rs");

/// 0.1 XLM.
pub const MIN_BET: i128 = 1_000_000;
/// Bets are accepted up to this many rounds before their lock.
pub const MAX_ROUNDS_AHEAD: u64 = 3;
/// Bounded so settlement fits one transaction.
pub const MAX_BETTORS: u32 = 40;
/// A leaderboard season lasts one week.
pub const SEASON_SECS: u64 = 7 * 86_400;
pub const MAX_SEASON_PLAYERS: u32 = 200;
pub const MAX_NAME: u32 = 40;

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 30 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    RoomNotFound = 1,
    BadPeriod = 2,
    BadName = 3,
    UnknownMarket = 4,
    BetTooSmall = 5,
    /// The lock time is not one of this room's boundaries.
    BadLock = 6,
    /// The round has locked.
    RoundLocked = 7,
    /// Bets open at most MAX_ROUNDS_AHEAD rounds before the lock.
    TooFarAhead = 8,
    InsufficientBalance = 9,
    /// A player backs one side per round.
    SideLocked = 10,
    RoundFull = 11,
    /// settle() before the round's end boundary.
    TooEarly = 12,
    AlreadySettled = 13,
    /// The oracle has not published a boundary price yet; retry later.
    OraclePending = 14,
    NoBets = 15,
    BadAmount = 16,
    /// Bets close JOIN_LEAD before the lock boundary.
    BellTooClose = 17,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Room {
    pub id: u32,
    pub creator: Address,
    pub name: String,
    pub market: Market,
    pub period: u64,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RoundStatus {
    Open,
    Settled,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Round {
    pub room: u32,
    pub lock_ts: u64,
    pub up_pool: i128,
    pub down_pool: i128,
    pub bettors: Vec<Address>,
    pub status: RoundStatus,
    pub start_price: i128,
    pub end_price: i128,
    /// 1 = up won, 2 = down won, 0 = refunded (flat, one-sided or stale).
    pub outcome: u32,
    pub stale: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Bet {
    pub up: bool,
    pub amount: i128,
    /// Credited at settlement.
    pub payout: i128,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Stats {
    pub rounds: u32,
    pub wins: u32,
    pub staked: i128,
    pub returned: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Standing {
    pub player: Address,
    pub stats: Stats,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Feeds,
    NextRoom,
    Room(u32),
    Round(u32, u64),
    Bet(u32, u64, Address),
    Balance(Address),
    Stats(u32, u64, Address),
    Players(u32, u64),
}

#[contractevent(topics = ["room", "create"])]
pub struct RoomCreated {
    #[topic]
    pub room: u32,
    pub creator: Address,
    pub period: u64,
}

#[contractevent(topics = ["room", "bet"])]
pub struct BetPlaced {
    #[topic]
    pub room: u32,
    #[topic]
    pub lock_ts: u64,
    pub player: Address,
    pub up: bool,
    pub amount: i128,
}

#[contractevent(topics = ["room", "settle"])]
pub struct RoundSettled {
    #[topic]
    pub room: u32,
    #[topic]
    pub lock_ts: u64,
    pub outcome: u32,
    pub pool: i128,
    pub stale: bool,
}

#[contractevent(topics = ["room", "wallet"])]
pub struct WalletMoved {
    #[topic]
    pub player: Address,
    /// Positive: deposit. Negative: withdrawal.
    pub delta: i128,
    pub balance: i128,
}

#[contract]
pub struct RoomsContract;

fn tk(env: &Env) -> token::TokenClient<'_> {
    let id: Address = env.storage().instance().get(&Key::Token).unwrap();
    token::TokenClient::new(env, &id)
}

fn feeds(env: &Env) -> Vec<Address> {
    env.storage().instance().get(&Key::Feeds).unwrap()
}

fn keep(env: &Env, key: &Key) {
    env.storage().persistent().extend_ttl(key, KEEP, KEEP);
}

fn put<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, v: &V) {
    env.storage().persistent().set(key, v);
    keep(env, key);
}

fn room(env: &Env, id: u32) -> Result<Room, Error> {
    env.storage().persistent().get(&Key::Room(id)).ok_or(Error::RoomNotFound)
}

fn balance(env: &Env, who: &Address) -> i128 {
    env.storage().persistent().get(&Key::Balance(who.clone())).unwrap_or(0)
}

fn set_balance(env: &Env, who: &Address, v: i128) {
    put(env, &Key::Balance(who.clone()), &v);
}

fn empty_round(env: &Env, room: u32, lock_ts: u64) -> Round {
    Round {
        room,
        lock_ts,
        up_pool: 0,
        down_pool: 0,
        bettors: Vec::new(env),
        status: RoundStatus::Open,
        start_price: 0,
        end_price: 0,
        outcome: 0,
        stale: false,
    }
}

pub fn season_of(ts: u64) -> u64 {
    ts / SEASON_SECS
}

fn record(env: &Env, room: u32, season: u64, who: &Address, staked: i128, returned: i128, won: bool) {
    let key = Key::Stats(room, season, who.clone());
    let mut s: Stats = env.storage().persistent().get(&key).unwrap_or_default();
    if s.rounds == 0 {
        let pk = Key::Players(room, season);
        let mut players: Vec<Address> = env.storage().persistent().get(&pk).unwrap_or(Vec::new(env));
        if players.len() < MAX_SEASON_PLAYERS {
            players.push_back(who.clone());
            put(env, &pk, &players);
        }
    }
    s.rounds += 1;
    s.staked += staked;
    s.returned += returned;
    if won {
        s.wins += 1;
    }
    put(env, &key, &s);
}

#[contractimpl]
impl RoomsContract {
    pub fn __constructor(env: Env, token: Address, feeds: Vec<Address>) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage().instance().set(&Key::Feeds, &feeds);
        env.storage().instance().set(&Key::NextRoom, &1u32);
        env.storage().instance().extend_ttl(KEEP, KEEP);
    }

    /// Opens a room on one market with a 300, 900 or 3600 second round.
    pub fn create_room(env: Env, creator: Address, name: String, market: Market, period: u64) -> Result<u32, Error> {
        creator.require_auth();
        if period != 300 && period != 900 && period != 3_600 {
            return Err(Error::BadPeriod);
        }
        if name.len() == 0 || name.len() > MAX_NAME {
            return Err(Error::BadName);
        }
        if !market_is_live(&env, &feeds(&env), &market) {
            return Err(Error::UnknownMarket);
        }
        let id: u32 = env.storage().instance().get(&Key::NextRoom).unwrap();
        env.storage().instance().set(&Key::NextRoom, &(id + 1));
        env.storage().instance().extend_ttl(KEEP, KEEP);
        let r = Room { id, creator: creator.clone(), name, market, period, created_at: env.ledger().timestamp() };
        put(&env, &Key::Room(id), &r);
        RoomCreated { room: id, creator, period }.publish(&env);
        Ok(id)
    }

    /// Moves XLM from the player's account into their room wallet.
    pub fn deposit(env: Env, player: Address, amount: i128) -> Result<i128, Error> {
        player.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        tk(&env).transfer(&player, &env.current_contract_address(), &amount);
        let b = balance(&env, &player) + amount;
        set_balance(&env, &player, b);
        WalletMoved { player, delta: amount, balance: b }.publish(&env);
        Ok(b)
    }

    /// Pays room-wallet XLM back to the player's own address (never elsewhere).
    pub fn withdraw(env: Env, player: Address, amount: i128) -> Result<i128, Error> {
        player.require_auth();
        let b = balance(&env, &player);
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount > b {
            return Err(Error::InsufficientBalance);
        }
        set_balance(&env, &player, b - amount);
        tk(&env).transfer(&env.current_contract_address(), &player, &amount);
        WalletMoved { player, delta: -amount, balance: b - amount }.publish(&env);
        Ok(b - amount)
    }

    /// Backs Up or Down for the round that locks at `lock_ts`, from the room wallet, until `JOIN_LEAD` before it.
    pub fn bet(env: Env, player: Address, room_id: u32, lock_ts: u64, up: bool, amount: i128) -> Result<Round, Error> {
        player.require_auth();
        let r = room(&env, room_id)?;
        if amount < MIN_BET {
            return Err(Error::BetTooSmall);
        }
        if lock_ts % r.period != 0 {
            return Err(Error::BadLock);
        }
        let now = env.ledger().timestamp();
        if now >= lock_ts {
            return Err(Error::RoundLocked);
        }
        if !in_time(&env, lock_ts) {
            return Err(Error::BellTooClose);
        }
        if lock_ts > now + MAX_ROUNDS_AHEAD * r.period {
            return Err(Error::TooFarAhead);
        }
        let b = balance(&env, &player);
        if amount > b {
            return Err(Error::InsufficientBalance);
        }
        let rk = Key::Round(room_id, lock_ts);
        let mut round: Round = env.storage().persistent().get(&rk).unwrap_or(empty_round(&env, room_id, lock_ts));
        let bk = Key::Bet(room_id, lock_ts, player.clone());
        let mut bet: Bet = match env.storage().persistent().get::<_, Bet>(&bk) {
            Some(prev) => {
                if prev.up != up {
                    return Err(Error::SideLocked);
                }
                prev
            }
            None => {
                if round.bettors.len() >= MAX_BETTORS {
                    return Err(Error::RoundFull);
                }
                round.bettors.push_back(player.clone());
                Bet { up, amount: 0, payout: 0 }
            }
        };
        bet.amount += amount;
        if up {
            round.up_pool += amount;
        } else {
            round.down_pool += amount;
        }
        set_balance(&env, &player, b - amount);
        put(&env, &bk, &bet);
        put(&env, &rk, &round);
        BetPlaced { room: room_id, lock_ts, player, up, amount }.publish(&env);
        Ok(round)
    }

    /// Settles the round that locked at `lock_ts`. Anyone may call it after
    /// the round's end boundary; winnings land in the room wallets.
    pub fn settle(env: Env, room_id: u32, lock_ts: u64) -> Result<Round, Error> {
        let r = room(&env, room_id)?;
        let rk = Key::Round(room_id, lock_ts);
        let mut round: Round = env.storage().persistent().get(&rk).ok_or(Error::NoBets)?;
        if round.status != RoundStatus::Open {
            return Err(Error::AlreadySettled);
        }
        let end = lock_ts + r.period;
        let now = env.ledger().timestamp();
        if now < end {
            return Err(Error::TooEarly);
        }
        let f = feeds(&env);
        let p0 = price_at(&env, &f, &r.market, lock_ts);
        let p1 = price_at(&env, &f, &r.market, end);
        round.start_price = p0.unwrap_or(0);
        round.end_price = p1.unwrap_or(0);
        let winner_up: Option<bool> = match (p0, p1) {
            (Some(a), Some(b)) => {
                if b > a {
                    Some(true)
                } else if b < a {
                    Some(false)
                } else {
                    None
                }
            }
            _ => {
                if now < end + STALE_GRACE {
                    return Err(Error::OraclePending);
                }
                round.stale = true;
                None
            }
        };
        let pool = round.up_pool + round.down_pool;
        let win_pool = match winner_up {
            Some(true) => round.up_pool,
            Some(false) => round.down_pool,
            None => 0,
        };
        // A flat price, a stale oracle or nobody on one side: everyone is refunded.
        let refund = winner_up.is_none() || win_pool == 0 || win_pool == pool;
        let season = season_of(lock_ts);
        let mut paid: i128 = 0;
        let mut last_winner: Option<Address> = None;
        for p in round.bettors.iter() {
            let bk = Key::Bet(room_id, lock_ts, p.clone());
            let mut bet: Bet = env.storage().persistent().get(&bk).unwrap();
            let won = !refund && Some(bet.up) == winner_up;
            bet.payout = if refund {
                bet.amount
            } else if won {
                bet.amount * pool / win_pool
            } else {
                0
            };
            if won {
                last_winner = Some(p.clone());
            }
            paid += bet.payout;
            put(&env, &bk, &bet);
            set_balance(&env, &p, balance(&env, &p) + bet.payout);
            record(&env, room_id, season, &p, bet.amount, bet.payout, won);
        }
        // Rounding dust from the pro-rata split goes to the last winner, so the
        // pool is always paid out in full.
        let dust = pool - paid;
        if dust > 0 {
            if let Some(w) = last_winner {
                let bk = Key::Bet(room_id, lock_ts, w.clone());
                let mut bet: Bet = env.storage().persistent().get(&bk).unwrap();
                bet.payout += dust;
                put(&env, &bk, &bet);
                set_balance(&env, &w, balance(&env, &w) + dust);
                let sk = Key::Stats(room_id, season, w.clone());
                let mut s: Stats = env.storage().persistent().get(&sk).unwrap();
                s.returned += dust;
                put(&env, &sk, &s);
            }
        }
        round.outcome = if refund {
            0
        } else if winner_up == Some(true) {
            1
        } else {
            2
        };
        round.status = if refund { RoundStatus::Refunded } else { RoundStatus::Settled };
        put(&env, &rk, &round);
        RoundSettled { room: room_id, lock_ts, outcome: round.outcome, pool, stale: round.stale }.publish(&env);
        Ok(round)
    }

    pub fn room(env: Env, id: u32) -> Result<Room, Error> {
        room(&env, id)
    }

    /// Up to `limit` (max 25) rooms, newest first, starting below `before` (0 = newest).
    pub fn rooms(env: Env, before: u32, limit: u32) -> Vec<Room> {
        let next: u32 = env.storage().instance().get(&Key::NextRoom).unwrap_or(1);
        let mut id = if before == 0 || before > next { next } else { before };
        let mut out = Vec::new(&env);
        while id > 1 && out.len() < limit.min(25) {
            id -= 1;
            if let Some(r) = env.storage().persistent().get::<_, Room>(&Key::Room(id)) {
                out.push_back(r);
            }
        }
        out
    }

    /// The round locking at `lock_ts` (empty if nobody has bet yet).
    pub fn round(env: Env, room_id: u32, lock_ts: u64) -> Round {
        env.storage().persistent().get(&Key::Round(room_id, lock_ts)).unwrap_or(empty_round(&env, room_id, lock_ts))
    }

    pub fn bet_of(env: Env, room_id: u32, lock_ts: u64, player: Address) -> Option<Bet> {
        env.storage().persistent().get(&Key::Bet(room_id, lock_ts, player))
    }

    pub fn balance(env: Env, player: Address) -> i128 {
        balance(&env, &player)
    }

    pub fn stats(env: Env, room_id: u32, season: u64, player: Address) -> Stats {
        env.storage().persistent().get(&Key::Stats(room_id, season, player)).unwrap_or_default()
    }

    /// Players' stats in a room for a season, in first-played order: up to
    /// `limit` (max 50) starting at `offset`.
    pub fn leaderboard(env: Env, room_id: u32, season: u64, offset: u32, limit: u32) -> Vec<Standing> {
        let players: Vec<Address> =
            env.storage().persistent().get(&Key::Players(room_id, season)).unwrap_or(Vec::new(&env));
        let mut out = Vec::new(&env);
        let end = players.len().min(offset.saturating_add(limit.min(50)));
        for i in offset..end {
            let p = players.get(i).unwrap();
            let stats: Stats = env.storage().persistent().get(&Key::Stats(room_id, season, p.clone())).unwrap_or_default();
            out.push_back(Standing { player: p, stats });
        }
        out
    }

    pub fn season(env: Env) -> u64 {
        season_of(env.ledger().timestamp())
    }

    pub fn feeds(env: Env) -> Vec<Address> {
        feeds(&env)
    }
}

#[cfg(test)]
mod test;
