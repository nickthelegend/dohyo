//! Agon Royale: up to 16 players, each on a different asset.
//!
//! Players join with equal stakes before the start boundary. A player may
//! pick a free asset from the royale's pool or leave it to the draw: at the
//! start, unpicked players are dealt the remaining assets using a drand
//! quicknet round committed at creation through Lathra's beacon contract
//! (BLS-verified on chain), so nobody, including the creator, can steer the
//! deal. After every 300 s oracle round the worst performer since the start
//! boundary is knocked out; an exact tie for last is broken with the same
//! drand output. The last one standing takes the pot in the same transaction.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env, Vec,
};

include!("../../shared/oracle.rs");

pub const MIN_STAKE: i128 = 1_000_000;
pub const MAX_PLAYERS: u32 = 16;
pub const MAX_LEAD: u64 = 6 * 3_600;
/// drand quicknet (Lathra's beacon pins the same chain).
pub const DRAND_GENESIS: u64 = 1_692_803_367;
pub const DRAND_PERIOD: u64 = 3;
/// The draw uses the quicknet round published 6 s after the start boundary.
pub const DRAW_LEAD_ROUNDS: u64 = 2;
/// Marks a player who has not been dealt an asset yet.
pub const UNDEALT: u32 = u32::MAX;

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 30 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    StakeTooSmall = 2,
    BadStart = 3,
    /// 2 to 16 players, and the pool must have an asset for each.
    BadSize = 4,
    UnknownMarket = 5,
    DuplicateMarket = 6,
    NotOpen = 7,
    LateJoin = 8,
    Full = 9,
    AlreadyIn = 10,
    /// The picked asset is not in the pool or is taken.
    PickTaken = 11,
    TooEarly = 12,
    NotLive = 13,
    /// The beacon has no verified output for the draw round yet: pass drand's signature.
    DrawPending = 14,
    OraclePending = 15,
    NotCreator = 16,
    /// Hosting or joining later than JOIN_LEAD before the start boundary is refused.
    BellTooClose = 17,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Open,
    Live,
    Finished,
    Cancelled,
    /// Refunded because the oracle never published a boundary price.
    Void,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entry {
    pub player: Address,
    /// Index into the pool, or UNDEALT.
    pub slot: u32,
    /// True if the player picked the asset; false if drand dealt it.
    pub picked: bool,
    pub start_price: i128,
    pub last_price: i128,
    /// Move since the start boundary, SCORE_SCALE = +100%.
    pub score: i128,
    /// The round this player was knocked out in (0 = still standing).
    pub out_round: u32,
    /// Final place (1 = winner), 0 until decided.
    pub place: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Royale {
    pub id: u64,
    pub creator: Address,
    pub stake: i128,
    pub start_ts: u64,
    pub max_players: u32,
    pub pool: Vec<Market>,
    pub entries: Vec<Entry>,
    pub status: Status,
    /// Lathra beacon commitment and the drand round it names.
    pub commit_id: u64,
    pub draw_round: u64,
    /// sha256(randomness || commit id || tag) from the beacon, zero until drawn.
    pub seed: BytesN<32>,
    /// Knockout rounds done so far.
    pub round: u32,
    pub winner: Option<Address>,
}

impl Royale {
    pub fn boundary(&self, k: u32) -> u64 {
        self.start_ts + RESOLUTION * k as u64
    }
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Stats {
    pub played: u32,
    pub wins: u32,
    pub staked: i128,
    pub returned: i128,
}

/// Lathra beacon's commitment record (same field layout).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BeaconCommitment {
    pub id: u64,
    pub owner: Address,
    pub round: u64,
    pub tag: BytesN<32>,
    pub committed_at: u64,
    pub committed_round: u64,
    pub output: Option<BytesN<32>>,
}

/// Lathra's deployed beacon (CDZBPWVZ…U3ZD7 on testnet).
#[contractclient(name = "BeaconClient")]
pub trait LathraBeacon {
    fn commit(env: Env, owner: Address, round: u64, tag: BytesN<32>) -> u64;
    fn reveal(env: Env, id: u64, signature: Option<BytesN<96>>) -> BytesN<32>;
    fn get_commitment(env: Env, id: u64) -> BeaconCommitment;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Feeds,
    Beacon,
    FirstId,
    NextId,
    Royale(u64),
    Stats(Address),
}

#[contractevent(topics = ["royale", "create"])]
pub struct Created {
    #[topic]
    pub id: u64,
    pub creator: Address,
    pub stake: i128,
    pub start_ts: u64,
    pub draw_round: u64,
}

#[contractevent(topics = ["royale", "join"])]
pub struct JoinedEv {
    #[topic]
    pub id: u64,
    pub player: Address,
    pub slot: u32,
}

#[contractevent(topics = ["royale", "start"])]
pub struct Started {
    #[topic]
    pub id: u64,
    pub seed: BytesN<32>,
}

#[contractevent(topics = ["royale", "ko"])]
pub struct KnockedOut {
    #[topic]
    pub id: u64,
    pub round: u32,
    pub player: Address,
    pub score: i128,
    /// True if drand broke a tie for last.
    pub tie_break: bool,
}

#[contractevent(topics = ["royale", "win"])]
pub struct Won {
    #[topic]
    pub id: u64,
    pub winner: Address,
    pub pot: i128,
}

#[contractevent(topics = ["royale", "end"])]
pub struct Ended {
    #[topic]
    pub id: u64,
    pub status: Status,
}

#[contract]
pub struct RoyaleContract;

fn tk(env: &Env) -> token::TokenClient<'_> {
    let id: Address = env.storage().instance().get(&Key::Token).unwrap();
    token::TokenClient::new(env, &id)
}

fn feeds(env: &Env) -> Vec<Address> {
    env.storage().instance().get(&Key::Feeds).unwrap()
}

fn beacon(env: &Env) -> BeaconClient<'_> {
    let id: Address = env.storage().instance().get(&Key::Beacon).unwrap();
    BeaconClient::new(env, &id)
}

fn load(env: &Env, id: u64) -> Result<Royale, Error> {
    env.storage().persistent().get(&Key::Royale(id)).ok_or(Error::NotFound)
}

fn save(env: &Env, r: &Royale) {
    let key = Key::Royale(r.id);
    env.storage().persistent().set(&key, r);
    env.storage().persistent().extend_ttl(&key, KEEP, KEEP);
    env.storage().instance().extend_ttl(KEEP, KEEP);
}

fn bump(env: &Env, who: &Address, staked: i128, returned: i128, won: bool) {
    let key = Key::Stats(who.clone());
    let mut s: Stats = env.storage().persistent().get(&key).unwrap_or_default();
    s.played += 1;
    s.staked += staked;
    s.returned += returned;
    if won {
        s.wins += 1;
    }
    env.storage().persistent().set(&key, &s);
    env.storage().persistent().extend_ttl(&key, KEEP, KEEP);
}

pub fn drand_round_at(ts: u64) -> u64 {
    if ts < DRAND_GENESIS {
        0
    } else {
        (ts - DRAND_GENESIS) / DRAND_PERIOD + 1
    }
}

/// A u32 drawn from the seed for (purpose, index).
fn draw(env: &Env, seed: &BytesN<32>, purpose: u8, index: u32) -> u32 {
    let mut b = Bytes::from_array(env, &seed.to_array());
    b.push_back(purpose);
    b.extend_from_array(&index.to_be_bytes());
    let h = env.crypto().sha256(&b).to_array();
    u32::from_be_bytes([h[0], h[1], h[2], h[3]])
}

fn refund_all(env: &Env, r: &Royale) {
    let t = tk(env);
    let me = env.current_contract_address();
    for e in r.entries.iter() {
        t.transfer(&me, &e.player, &r.stake);
    }
}

#[contractimpl]
impl RoyaleContract {
    /// `first_id`: the number of the first royale, so that a new contract can carry on above an older one's numbers.
    pub fn __constructor(env: Env, token: Address, feeds: Vec<Address>, beacon: Address, first_id: u64) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage().instance().set(&Key::Feeds, &feeds);
        env.storage().instance().set(&Key::Beacon, &beacon);
        env.storage().instance().set(&Key::FirstId, &first_id.max(1));
        env.storage().instance().set(&Key::NextId, &first_id.max(1));
        env.storage().instance().extend_ttl(KEEP, KEEP);
    }

    /// Creates a royale, joins the creator and commits to the drand round
    /// that will deal the assets. `pick`: the creator's pool index, or None to be dealt.
    pub fn create(
        env: Env,
        creator: Address,
        stake: i128,
        start_ts: u64,
        max_players: u32,
        pool: Vec<Market>,
        pick: Option<u32>,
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
        if max_players < 2 || max_players > MAX_PLAYERS || pool.len() < max_players || pool.len() > MAX_PLAYERS {
            return Err(Error::BadSize);
        }
        let f = feeds(&env);
        for (i, m) in pool.iter().enumerate() {
            for j in 0..i as u32 {
                if pool.get(j).unwrap() == m {
                    return Err(Error::DuplicateMarket);
                }
            }
            if !market_is_live(&env, &f, &m) {
                return Err(Error::UnknownMarket);
            }
        }
        if let Some(p) = pick {
            if p >= pool.len() {
                return Err(Error::PickTaken);
            }
        }
        tk(&env).transfer(&creator, &env.current_contract_address(), &stake);
        let id: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        env.storage().instance().set(&Key::NextId, &(id + 1));
        let draw_round = drand_round_at(start_ts) + DRAW_LEAD_ROUNDS;
        let mut tag = Bytes::from_array(&env, b"agon-royale:");
        tag.extend_from_array(&id.to_be_bytes());
        let tag = env.crypto().sha256(&tag).to_bytes();
        let commit_id = beacon(&env).commit(&env.current_contract_address(), &draw_round, &tag);
        let mut entries = Vec::new(&env);
        entries.push_back(Entry {
            player: creator.clone(),
            slot: pick.unwrap_or(UNDEALT),
            picked: pick.is_some(),
            start_price: 0,
            last_price: 0,
            score: 0,
            out_round: 0,
            place: 0,
        });
        let r = Royale {
            id,
            creator: creator.clone(),
            stake,
            start_ts,
            max_players,
            pool,
            entries,
            status: Status::Open,
            commit_id,
            draw_round,
            seed: BytesN::from_array(&env, &[0; 32]),
            round: 0,
            winner: None,
        };
        save(&env, &r);
        Created { id, creator, stake, start_ts, draw_round }.publish(&env);
        Ok(id)
    }

    /// Joins with the same stake, until `JOIN_LEAD` before the start boundary. `pick`: a free
    /// pool index, or None to be dealt an asset by drand at the start.
    pub fn join(env: Env, id: u64, player: Address, pick: Option<u32>) -> Result<(), Error> {
        player.require_auth();
        let mut r = load(&env, id)?;
        if r.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if env.ledger().timestamp() >= r.start_ts {
            return Err(Error::LateJoin);
        }
        if !in_time(&env, r.start_ts) {
            return Err(Error::BellTooClose);
        }
        if r.entries.len() >= r.max_players {
            return Err(Error::Full);
        }
        for e in r.entries.iter() {
            if e.player == player {
                return Err(Error::AlreadyIn);
            }
            if pick.is_some() && Some(e.slot) == pick {
                return Err(Error::PickTaken);
            }
        }
        if let Some(p) = pick {
            if p >= r.pool.len() {
                return Err(Error::PickTaken);
            }
        }
        tk(&env).transfer(&player, &env.current_contract_address(), &r.stake);
        r.entries.push_back(Entry {
            player: player.clone(),
            slot: pick.unwrap_or(UNDEALT),
            picked: pick.is_some(),
            start_price: 0,
            last_price: 0,
            score: 0,
            out_round: 0,
            place: 0,
        });
        save(&env, &r);
        JoinedEv { id, player, slot: pick.unwrap_or(UNDEALT) }.publish(&env);
        Ok(())
    }

    /// The creator may cancel before the start while nobody else has joined.
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut r = load(&env, id)?;
        if r.status != Status::Open {
            return Err(Error::NotOpen);
        }
        r.creator.require_auth();
        if r.entries.len() > 1 {
            return Err(Error::NotOpen);
        }
        refund_all(&env, &r);
        r.status = Status::Cancelled;
        save(&env, &r);
        Ended { id, status: r.status }.publish(&env);
        Ok(())
    }

    /// Starts the royale at or after the start boundary: reveals the drand
    /// draw through the beacon (pass the round's signature if nobody has
    /// posted it yet) and deals the unpicked assets. With fewer than two
    /// players it is cancelled and refunded instead. Anyone may call it.
    pub fn start(env: Env, id: u64, signature: Option<BytesN<96>>) -> Result<Royale, Error> {
        let mut r = load(&env, id)?;
        if r.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if env.ledger().timestamp() < r.start_ts {
            return Err(Error::TooEarly);
        }
        if r.entries.len() < 2 {
            refund_all(&env, &r);
            r.status = Status::Cancelled;
            save(&env, &r);
            Ended { id, status: r.status }.publish(&env);
            return Ok(r);
        }
        let b = beacon(&env);
        let seed = match b.try_reveal(&r.commit_id, &signature) {
            Ok(Ok(out)) => out,
            // Already revealed by someone else on the beacon: read the stored output.
            _ => b.get_commitment(&r.commit_id).output.ok_or(Error::DrawPending)?,
        };
        // Deal the free assets to unpicked players, in join order.
        let mut free: Vec<u32> = Vec::new(&env);
        for s in 0..r.pool.len() {
            if !r.entries.iter().any(|e| e.slot == s) {
                free.push_back(s);
            }
        }
        for i in 0..r.entries.len() {
            let mut e = r.entries.get(i).unwrap();
            if e.slot == UNDEALT {
                let j = draw(&env, &seed, 0, i) % free.len();
                e.slot = free.get(j).unwrap();
                free.remove(j);
                r.entries.set(i, e);
            }
        }
        r.seed = seed.clone();
        r.status = Status::Live;
        save(&env, &r);
        Started { id, seed }.publish(&env);
        Ok(r)
    }

    /// Runs the next knockout once its boundary has passed: reads every
    /// standing player's price at the start boundary and at boundary k, and
    /// knocks out the worst mover. Pays the pot when one player is left.
    /// Anyone may call it; the outcome depends only on oracle and drand data.
    pub fn advance(env: Env, id: u64) -> Result<Royale, Error> {
        let mut r = load(&env, id)?;
        if r.status != Status::Live {
            return Err(Error::NotLive);
        }
        let k = r.round + 1;
        let tk_ts = r.boundary(k);
        let now = env.ledger().timestamp();
        if now < tk_ts {
            return Err(Error::TooEarly);
        }
        let f = feeds(&env);
        let mut stale = false;
        for i in 0..r.entries.len() {
            let mut e = r.entries.get(i).unwrap();
            if e.out_round != 0 {
                continue;
            }
            let m = r.pool.get(e.slot).unwrap();
            if e.start_price == 0 {
                match price_at(&env, &f, &m, r.start_ts) {
                    Some(p) => e.start_price = p,
                    None => stale = true,
                }
            }
            match price_at(&env, &f, &m, tk_ts) {
                Some(p) => e.last_price = p,
                None => stale = true,
            }
            if !stale {
                e.score = score(e.start_price, e.last_price, true);
            }
            r.entries.set(i, e);
        }
        if stale {
            if now < tk_ts + STALE_GRACE {
                return Err(Error::OraclePending);
            }
            refund_all(&env, &r);
            for e in r.entries.iter() {
                if e.out_round == 0 {
                    bump(&env, &e.player, r.stake, r.stake, false);
                } else {
                    // Already counted at the knockout: only the refund is new.
                    let key = Key::Stats(e.player.clone());
                    let mut s: Stats = env.storage().persistent().get(&key).unwrap_or_default();
                    s.returned += r.stake;
                    env.storage().persistent().set(&key, &s);
                }
            }
            r.status = Status::Void;
            save(&env, &r);
            Ended { id, status: r.status }.publish(&env);
            return Ok(r);
        }
        // Lowest score among the standing players; drand breaks an exact tie.
        let mut alive: u32 = 0;
        let mut worst = i128::MAX;
        for e in r.entries.iter() {
            if e.out_round == 0 {
                alive += 1;
                if e.score < worst {
                    worst = e.score;
                }
            }
        }
        let mut tied: Vec<u32> = Vec::new(&env);
        for (i, e) in r.entries.iter().enumerate() {
            if e.out_round == 0 && e.score == worst {
                tied.push_back(i as u32);
            }
        }
        let loser = if tied.len() == 1 {
            tied.get(0).unwrap()
        } else {
            tied.get(draw(&env, &r.seed, 1, k) % tied.len()).unwrap()
        };
        let mut out = r.entries.get(loser).unwrap();
        out.out_round = k;
        out.place = alive;
        bump(&env, &out.player, r.stake, 0, false);
        KnockedOut { id, round: k, player: out.player.clone(), score: out.score, tie_break: tied.len() > 1 }.publish(&env);
        r.entries.set(loser, out);
        r.round = k;
        if alive == 2 {
            let pot = r.stake * r.entries.len() as i128;
            for i in 0..r.entries.len() {
                let mut e = r.entries.get(i).unwrap();
                if e.out_round == 0 {
                    e.place = 1;
                    tk(&env).transfer(&env.current_contract_address(), &e.player, &pot);
                    bump(&env, &e.player, r.stake, pot, true);
                    Won { id, winner: e.player.clone(), pot }.publish(&env);
                    r.winner = Some(e.player.clone());
                    r.entries.set(i, e);
                }
            }
            r.status = Status::Finished;
            Ended { id, status: r.status }.publish(&env);
        }
        save(&env, &r);
        Ok(r)
    }

    pub fn get(env: Env, id: u64) -> Result<Royale, Error> {
        load(&env, id)
    }

    /// Up to `limit` (max 20) royales, newest first, below `before` (0 = newest).
    pub fn list(env: Env, before: u64, limit: u32) -> Vec<Royale> {
        let first = Self::first_id(env.clone());
        let next: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        let mut id = if before == 0 || before > next { next } else { before };
        let mut out = Vec::new(&env);
        while id > first && out.len() < limit.min(20) {
            id -= 1;
            if let Some(r) = env.storage().persistent().get::<_, Royale>(&Key::Royale(id)) {
                out.push_back(r);
            }
        }
        out
    }

    pub fn first_id(env: Env) -> u64 {
        env.storage().instance().get(&Key::FirstId).unwrap()
    }

    pub fn stats(env: Env, who: Address) -> Stats {
        env.storage().persistent().get(&Key::Stats(who)).unwrap_or_default()
    }

    pub fn beacon(env: Env) -> Address {
        env.storage().instance().get(&Key::Beacon).unwrap()
    }

    pub fn feeds(env: Env) -> Vec<Address> {
        feeds(&env)
    }
}

#[cfg(test)]
mod test;
