//! Agon Clash: a 1v1 price fight with equal stakes in the XLM SAC.
//!
//! Each fighter backs a side: an asset on a pinned Reflector feed and a
//! direction. "XLM up vs XLM down" and "BTC up vs ETH up" are both sides.
//! The fight starts on a 300 s oracle boundary and lasts N boundaries.
//! Settlement reads `price(asset, start)` and `price(asset, end)` from the
//! oracle's own timestamps, so nobody can time the result: not the players,
//! not the keeper who calls `settle`. The better score takes both stakes in
//! one transfer; an exact tie refunds both. If the oracle never publishes a
//! boundary price, the fight is void after `STALE_GRACE` and both are refunded.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, Vec,
};

include!("../../shared/oracle.rs");

/// 0.1 XLM.
pub const MIN_STAKE: i128 = 1_000_000;
/// 12 boundaries = 60 minutes.
pub const MAX_ROUNDS: u32 = 12;
/// A clash is opened at most a day ahead (Reflector keeps 24 h of history).
pub const MAX_LEAD: u64 = 86_400 - RESOLUTION * MAX_ROUNDS as u64 - STALE_GRACE;

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 30 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    StakeTooSmall = 2,
    BadStart = 3,
    BadRounds = 4,
    UnknownMarket = 5,
    /// The clash is not open for joining (already matched, settled or cancelled).
    NotOpen = 6,
    /// Joining at or after the start boundary is refused.
    LateJoin = 7,
    CannotFightYourself = 8,
    /// Both fighters picked the same asset and direction.
    SameSide = 9,
    /// The clash is reserved for another opponent.
    NotInvited = 10,
    /// settle() before the end boundary.
    TooEarly = 11,
    /// The clash was already settled, voided or cancelled.
    AlreadySettled = 12,
    /// The oracle has not published a boundary price yet; retry later.
    OraclePending = 13,
    NotMatched = 14,
    /// Only the creator may cancel before the start boundary.
    NotCreator = 15,
    /// The joiner must take the corner the creator offered.
    WrongSide = 16,
    /// Opening or joining later than JOIN_LEAD before the start boundary is refused.
    BellTooClose = 17,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Side {
    pub market: Market,
    pub up: bool,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Open,
    Matched,
    Settled,
    /// Refunded: an exact tie or a stale oracle.
    Refunded,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Clash {
    pub id: u64,
    pub creator: Address,
    /// The creator's corner.
    pub a: Side,
    /// The other corner. If `b_open`, the joiner picks it at join time.
    pub b: Side,
    pub b_open: bool,
    /// If set, only this address may join.
    pub invited: Option<Address>,
    pub joiner: Option<Address>,
    pub stake: i128,
    pub start_ts: u64,
    pub rounds: u32,
    pub created_at: u64,
    pub status: Status,
    /// Boundary prices and scores, filled at settlement (0 until then).
    pub a_start: i128,
    pub a_end: i128,
    pub b_start: i128,
    pub b_end: i128,
    pub a_score: i128,
    pub b_score: i128,
    /// None on a tie, a void (stale) fight, or before settlement.
    pub winner: Option<Address>,
    pub stale: bool,
    pub settled_at: u64,
}

impl Clash {
    pub fn end_ts(&self) -> u64 {
        self.start_ts + RESOLUTION * self.rounds as u64
    }
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Stats {
    pub fights: u32,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    pub staked: i128,
    /// Gross paid back to this fighter (wins + refunds).
    pub returned: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Feeds,
    FirstId,
    NextId,
    Clash(u64),
    Stats(Address),
}

#[contractevent(topics = ["clash", "open"])]
pub struct Opened {
    #[topic]
    pub id: u64,
    pub creator: Address,
    pub stake: i128,
    pub start_ts: u64,
    pub rounds: u32,
}

#[contractevent(topics = ["clash", "join"])]
pub struct Joined {
    #[topic]
    pub id: u64,
    pub joiner: Address,
}

#[contractevent(topics = ["clash", "settle"])]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub winner: Option<Address>,
    pub a_score: i128,
    pub b_score: i128,
    pub stale: bool,
}

#[contractevent(topics = ["clash", "cancel"])]
pub struct Cancelled {
    #[topic]
    pub id: u64,
}

#[contract]
pub struct ClashContract;

fn first(env: &Env) -> u64 {
    env.storage().instance().get(&Key::FirstId).unwrap()
}

fn token(env: &Env) -> token::TokenClient<'_> {
    let id: Address = env.storage().instance().get(&Key::Token).unwrap();
    token::TokenClient::new(env, &id)
}

fn feeds(env: &Env) -> Vec<Address> {
    env.storage().instance().get(&Key::Feeds).unwrap()
}

fn load(env: &Env, id: u64) -> Result<Clash, Error> {
    env.storage().persistent().get(&Key::Clash(id)).ok_or(Error::NotFound)
}

fn save(env: &Env, c: &Clash) {
    let key = Key::Clash(c.id);
    env.storage().persistent().set(&key, c);
    env.storage().persistent().extend_ttl(&key, KEEP, KEEP);
    env.storage().instance().extend_ttl(KEEP, KEEP);
}

fn bump_stats(env: &Env, who: &Address, staked: i128, returned: i128, win: Option<bool>) {
    let key = Key::Stats(who.clone());
    let mut s: Stats = env.storage().persistent().get(&key).unwrap_or_default();
    s.fights += 1;
    s.staked += staked;
    s.returned += returned;
    match win {
        Some(true) => s.wins += 1,
        Some(false) => s.losses += 1,
        None => s.draws += 1,
    }
    env.storage().persistent().set(&key, &s);
    env.storage().persistent().extend_ttl(&key, KEEP, KEEP);
}

#[contractimpl]
impl ClashContract {
    /// `token`: the stake token (the native XLM SAC). `feeds`: the SEP-40 feeds
    /// fighters may pick from, pinned for the life of the contract. `first_id`: the number of the first clash, so
    /// that a new contract can carry on above an older one's numbers.
    pub fn __constructor(env: Env, token: Address, feeds: Vec<Address>, first_id: u64) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage().instance().set(&Key::Feeds, &feeds);
        env.storage().instance().set(&Key::FirstId, &first_id.max(1));
        env.storage().instance().set(&Key::NextId, &first_id.max(1));
        env.storage().instance().extend_ttl(KEEP, KEEP);
    }

    /// Opens a clash and escrows the creator's stake. `a` is the creator's
    /// corner; `b` is the corner offered to the opponent, or any side the
    /// joiner picks when `b` is None. Refused later than `JOIN_LEAD` before the start boundary.
    pub fn open(
        env: Env,
        creator: Address,
        a: Side,
        b: Option<Side>,
        stake: i128,
        start_ts: u64,
        rounds: u32,
        invited: Option<Address>,
    ) -> Result<u64, Error> {
        creator.require_auth();
        if stake < MIN_STAKE {
            return Err(Error::StakeTooSmall);
        }
        let now = env.ledger().timestamp();
        if start_ts % RESOLUTION != 0 || start_ts <= now || start_ts > now + MAX_LEAD {
            return Err(Error::BadStart);
        }
        if !in_time(&env, start_ts) {
            return Err(Error::BellTooClose);
        }
        if rounds == 0 || rounds > MAX_ROUNDS {
            return Err(Error::BadRounds);
        }
        let f = feeds(&env);
        if !market_is_live(&env, &f, &a.market) {
            return Err(Error::UnknownMarket);
        }
        if let Some(b) = &b {
            if *b == a {
                return Err(Error::SameSide);
            }
            if !market_is_live(&env, &f, &b.market) {
                return Err(Error::UnknownMarket);
            }
        }
        if invited.as_ref() == Some(&creator) {
            return Err(Error::CannotFightYourself);
        }
        token(&env).transfer(&creator, &env.current_contract_address(), &stake);
        let id: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        env.storage().instance().set(&Key::NextId, &(id + 1));
        let c = Clash {
            id,
            creator: creator.clone(),
            b_open: b.is_none(),
            b: b.unwrap_or(a.clone()),
            a,
            invited,
            joiner: None,
            stake,
            start_ts,
            rounds,
            created_at: now,
            status: Status::Open,
            a_start: 0,
            a_end: 0,
            b_start: 0,
            b_end: 0,
            a_score: 0,
            b_score: 0,
            winner: None,
            stale: false,
            settled_at: 0,
        };
        save(&env, &c);
        Opened { id, creator, stake, start_ts, rounds }.publish(&env);
        Ok(id)
    }

    /// Takes corner b and escrows an equal stake. `side` must equal the offered
    /// corner, or (on an open challenge) any side other than the creator's.
    /// Refused later than `JOIN_LEAD` before the start boundary.
    pub fn join(env: Env, id: u64, joiner: Address, side: Side) -> Result<(), Error> {
        joiner.require_auth();
        let mut c = load(&env, id)?;
        if c.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if env.ledger().timestamp() >= c.start_ts {
            return Err(Error::LateJoin);
        }
        if !in_time(&env, c.start_ts) {
            return Err(Error::BellTooClose);
        }
        if joiner == c.creator {
            return Err(Error::CannotFightYourself);
        }
        if let Some(inv) = &c.invited {
            if *inv != joiner {
                return Err(Error::NotInvited);
            }
        }
        if side == c.a {
            return Err(Error::SameSide);
        }
        if c.b_open {
            if !market_is_live(&env, &feeds(&env), &side.market) {
                return Err(Error::UnknownMarket);
            }
            c.b = side;
        } else if side != c.b {
            return Err(Error::WrongSide);
        }
        token(&env).transfer(&joiner, &env.current_contract_address(), &c.stake);
        c.joiner = Some(joiner.clone());
        c.status = Status::Matched;
        save(&env, &c);
        Joined { id, joiner }.publish(&env);
        Ok(())
    }

    /// Refunds an unmatched clash. The creator may cancel any time before a
    /// match; after the start boundary anyone may (the creator still gets the stake).
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut c = load(&env, id)?;
        if c.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if env.ledger().timestamp() < c.start_ts {
            c.creator.require_auth();
        }
        token(&env).transfer(&env.current_contract_address(), &c.creator, &c.stake);
        c.status = Status::Cancelled;
        save(&env, &c);
        Cancelled { id }.publish(&env);
        Ok(())
    }

    /// Settles a matched clash after its end boundary. Anyone may call it; the
    /// result depends only on the oracle's boundary prices. One transaction
    /// pays the winner both stakes, or refunds both on a tie or a void fight.
    pub fn settle(env: Env, id: u64) -> Result<Clash, Error> {
        let mut c = load(&env, id)?;
        match c.status {
            Status::Matched => {}
            Status::Open => return Err(Error::NotMatched),
            _ => return Err(Error::AlreadySettled),
        }
        let now = env.ledger().timestamp();
        let end = c.end_ts();
        if now < end {
            return Err(Error::TooEarly);
        }
        let joiner = c.joiner.clone().unwrap();
        let f = feeds(&env);
        let a0 = price_at(&env, &f, &c.a.market, c.start_ts);
        let a1 = price_at(&env, &f, &c.a.market, end);
        let b0 = price_at(&env, &f, &c.b.market, c.start_ts);
        let b1 = price_at(&env, &f, &c.b.market, end);
        let tk = token(&env);
        let me = env.current_contract_address();
        c.a_start = a0.unwrap_or(0);
        c.a_end = a1.unwrap_or(0);
        c.b_start = b0.unwrap_or(0);
        c.b_end = b1.unwrap_or(0);
        c.settled_at = now;
        match (a0, a1, b0, b1) {
            (Some(a0), Some(a1), Some(b0), Some(b1)) => {
                c.a_score = score(a0, a1, c.a.up);
                c.b_score = score(b0, b1, c.b.up);
                if c.a_score == c.b_score {
                    tk.transfer(&me, &c.creator, &c.stake);
                    tk.transfer(&me, &joiner, &c.stake);
                    bump_stats(&env, &c.creator, c.stake, c.stake, None);
                    bump_stats(&env, &joiner, c.stake, c.stake, None);
                    c.status = Status::Refunded;
                } else {
                    let a_won = c.a_score > c.b_score;
                    let w = if a_won { c.creator.clone() } else { joiner.clone() };
                    tk.transfer(&me, &w, &(c.stake * 2));
                    bump_stats(&env, &c.creator, c.stake, if a_won { c.stake * 2 } else { 0 }, Some(a_won));
                    bump_stats(&env, &joiner, c.stake, if a_won { 0 } else { c.stake * 2 }, Some(!a_won));
                    c.winner = Some(w);
                    c.status = Status::Settled;
                }
            }
            _ => {
                if now < end + STALE_GRACE {
                    return Err(Error::OraclePending);
                }
                tk.transfer(&me, &c.creator, &c.stake);
                tk.transfer(&me, &joiner, &c.stake);
                bump_stats(&env, &c.creator, c.stake, c.stake, None);
                bump_stats(&env, &joiner, c.stake, c.stake, None);
                c.stale = true;
                c.status = Status::Refunded;
            }
        }
        save(&env, &c);
        Settled { id, winner: c.winner.clone(), a_score: c.a_score, b_score: c.b_score, stale: c.stale }.publish(&env);
        Ok(c)
    }

    pub fn get(env: Env, id: u64) -> Result<Clash, Error> {
        load(&env, id)
    }

    /// Up to `limit` (max 25) clashes, newest first, starting below `before` (0 = from the newest).
    pub fn list(env: Env, before: u64, limit: u32) -> Vec<Clash> {
        let first = first(&env);
        let next: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        let mut id = if before == 0 || before > next { next } else { before };
        let mut out = Vec::new(&env);
        let limit = limit.min(25);
        while id > first && out.len() < limit {
            id -= 1;
            if let Some(c) = env.storage().persistent().get::<_, Clash>(&Key::Clash(id)) {
                out.push_back(c);
            }
        }
        out
    }

    /// How many clashes were opened here. The newest one is number `first_id() + count() - 1`.
    pub fn count(env: Env) -> u64 {
        env.storage().instance().get::<_, u64>(&Key::NextId).unwrap() - first(&env)
    }

    pub fn first_id(env: Env) -> u64 {
        first(&env)
    }

    pub fn stats(env: Env, who: Address) -> Stats {
        env.storage().persistent().get(&Key::Stats(who)).unwrap_or_default()
    }

    pub fn feeds(env: Env) -> Vec<Address> {
        feeds(&env)
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }

    /// True if the market's feed currently has a price for it.
    pub fn market_live(env: Env, market: Market) -> bool {
        market_is_live(&env, &feeds(&env), &market)
    }
}

#[cfg(test)]
mod test;
