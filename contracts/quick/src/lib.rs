//! Dohyo quick bout: two coins, five real minutes of the last day, paid at once.
//!
//! Two players put in the same stake and each picks a coin. Only then, in `join`, is a drand round fixed that
//! lies in the future. Its number draws two things: which five minutes of the 20 hours before the join are fought,
//! and whether the bigger rise or the bigger fall wins them. `finish` reads both coins' prices at both ends of those
//! minutes from Reflector itself and pays the winner both stakes.
//!
//! The past day is public, so a pick could be better than another if only the minutes were drawn: over the week of
//! Dec 17 2026 the best pick would have won up to 62% (docs/QUICK.md). With the second draw every pick wins exactly
//! as many of the 480 possible bouts as the other one, whatever the prices were: turning "rise" into "fall" turns the
//! winner round. So it is luck, 50:50, and it counts for no season.
//!
//! A bout is named by who opened it and that player's own count, `(opener, n)`. There is no number that everybody
//! shares: a transaction says beforehand which entries it writes, so with one, two players who open in the same ledger
//! would want the same entry and the second would fail.
//!
//! There is no fee, no owner and no way to change the code. Money leaves in three ways only: both stakes to the
//! winner, each stake back to who gave it, or an open bout's stake back to its owner (docs/QUICK.md has the list).
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address, Bytes,
    BytesN, Env, Symbol, Vec,
};

include!("../../shared/oracle.rs");

/// 0.1 XLM, as in the fights.
pub const MIN_STAKE: i128 = 1_000_000;
/// How many pieces of five minutes the drum holds: 20 hours. Reflector keeps its last 256 bells, 21 hours and 20 minutes,
/// so the oldest piece can be read for 70 to 75 minutes after the join. That is more than STALE_GRACE, the hour in which
/// a missing price is waited for.
pub const PIECES: u64 = 240;
/// drand quicknet (Lathra's beacon pins the same chain).
pub const DRAND_GENESIS: u64 = 1_692_803_367;
pub const DRAND_PERIOD: u64 = 3;
/// The number comes from the fourth round after the one that is current at the join, by the ledger's time: 10, 11 or 12
/// seconds later. Nobody who joins may know it, so a ledger's time may be behind the real one by up to 9 seconds. Testnet's
/// ledgers are there about one second after their own time (docs/QUICK.md).
pub const LEAD_ROUNDS: u64 = 4;
/// So long the number may take. After that both get their stake back, unless the beacon shows that drand went on.
pub const NUMBER_LATE: u64 = 3_600;
/// A bout that nobody finished within a day goes back to both. The oracle has dropped all of its prices by then, and this
/// way no stake can ever hang on the oracle or the beacon.
pub const TOO_LATE: u64 = 86_400;

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 30 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// This player has opened no bout, or none with this count.
    NotFound = 1,
    StakeTooSmall = 2,
    /// Not one of the coins this contract was made with (`coins`).
    UnknownCoin = 3,
    /// One open bout per player. Take the old one back first.
    AlreadyOpen = 4,
    /// Somebody was faster, or the bout was taken back.
    NotOpen = 5,
    CannotFightYourself = 6,
    /// Two times the same coin would always end even.
    SameCoin = 7,
    /// Nobody has joined this bout yet.
    NotMatched = 8,
    AlreadyOver = 9,
    /// The beacon doesn't know the drawn number yet: pass drand's signature of `draw_round`.
    NumberPending = 10,
    /// The oracle has no price yet for one end of the drawn minutes. For an hour after the join that is no reason to end.
    PricePending = 11,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    /// Waits for a rival. Only its owner can take it back.
    Open,
    /// Both are in, the number is awaited.
    Matched,
    /// Over: the winner has both stakes.
    Won,
    /// Over, both have their stake back: both coins moved exactly alike.
    Even,
    /// Over, both have their stake back: an hour after the join the oracle has no price for one end of the drawn minutes.
    NoPrice,
    /// Over, both have their stake back: nobody brought the number for an hour, and the beacon knows no round that late.
    NoNumber,
    /// Over, both have their stake back: nobody finished it for a day.
    TooLate,
    /// Taken back by its owner before anybody joined.
    TakenBack,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Bout {
    /// Who opened it. With `n` it is the bout's name.
    pub a: Address,
    /// `a`'s own count of opened bouts, from 1.
    pub n: u32,
    pub a_coin: Symbol,
    pub b: Option<Address>,
    pub b_coin: Option<Symbol>,
    /// What each of the two puts in.
    pub stake: i128,
    pub status: Status,
    pub opened_at: u64,
    pub joined_at: u64,
    /// The last bell of the day the minutes are drawn from. Fixed at the join, like the round.
    pub day_end: u64,
    /// The drand round that decides. Fixed at the join, 10 to 12 seconds before drand publishes it.
    pub draw_round: u64,
    /// sha256("dohyo-quick" || this contract || a || n || the round's randomness), zero until drawn.
    pub number: BytesN<32>,
    /// The first of the drawn five minutes, 0 until drawn.
    pub start_ts: u64,
    /// True: the bigger rise wins. False: the bigger fall wins.
    pub rise: bool,
    pub a_start: i128,
    pub a_end: i128,
    pub b_start: i128,
    pub b_end: i128,
    /// How far each coin went in the drawn direction, SCORE_SCALE = 100%. The higher one wins.
    pub a_score: i128,
    pub b_score: i128,
    pub winner: Option<Address>,
    pub over_at: u64,
    /// Who couldn't be given the stake back, because the account can't receive right now. `finish` tries again.
    pub owed: Vec<Address>,
}

/// A drand round as the beacon keeps it, after it has checked drand's signature (same field layout).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoundRecord {
    pub round: u64,
    pub randomness: BytesN<32>,
    pub ledger: u32,
    pub verified_at: u64,
}

/// Lathra's deployed beacon (CDZBPWVZ…U3ZD7 on testnet).
#[contractclient(name = "BeaconClient")]
pub trait LathraBeacon {
    fn submit(env: Env, round: u64, signature: BytesN<96>) -> RoundRecord;
    fn randomness(env: Env, round: u64) -> Option<BytesN<32>>;
    fn latest(env: Env) -> u64;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Feeds,
    Beacon,
    Coins,
    /// How many bouts this player has opened.
    Opened(Address),
    Bout(Address, u32),
}

// Every event names the bout: who opened it is a topic, so one player's bouts can be asked for, and `n` is in the data.

#[contractevent(topics = ["quick", "open"])]
pub struct Opened {
    #[topic]
    pub opener: Address,
    pub n: u32,
    pub coin: Symbol,
    pub stake: i128,
}

#[contractevent(topics = ["quick", "join"])]
pub struct Joined {
    #[topic]
    pub opener: Address,
    pub n: u32,
    pub player: Address,
    pub coin: Symbol,
    pub draw_round: u64,
    pub day_end: u64,
}

#[contractevent(topics = ["quick", "over"])]
pub struct Over {
    #[topic]
    pub opener: Address,
    pub n: u32,
    pub status: Status,
    pub winner: Option<Address>,
    pub start_ts: u64,
    pub rise: bool,
    pub a_score: i128,
    pub b_score: i128,
}

#[contractevent(topics = ["quick", "back"])]
pub struct TakenBack {
    #[topic]
    pub opener: Address,
    pub n: u32,
}

#[contract]
pub struct QuickContract;

fn token(env: &Env) -> token::TokenClient<'_> {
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

fn coins(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&Key::Coins).unwrap()
}

fn market(coin: &Symbol) -> Market {
    Market { feed: 0, symbol: coin.clone() }
}

fn load(env: &Env, opener: &Address, n: u32) -> Result<Bout, Error> {
    env.storage().persistent().get(&Key::Bout(opener.clone(), n)).ok_or(Error::NotFound)
}

/// How many bouts this player has opened so far.
fn opened(env: &Env, player: &Address) -> u32 {
    env.storage().persistent().get(&Key::Opened(player.clone())).unwrap_or(0)
}

fn save(env: &Env, b: &Bout) {
    let key = Key::Bout(b.a.clone(), b.n);
    env.storage().persistent().set(&key, b);
    env.storage().persistent().extend_ttl(&key, KEEP, KEEP);
    env.storage().instance().extend_ttl(KEEP, KEEP);
}

/// The drand round that is current at `ts`.
pub fn drand_round_at(ts: u64) -> u64 {
    if ts < DRAND_GENESIS {
        0
    } else {
        (ts - DRAND_GENESIS) / DRAND_PERIOD + 1
    }
}

/// The bout's own number: the round's randomness together with this contract, who opened the bout and that player's
/// count. So two bouts on the same round are drawn differently, here and on any other contract with this code.
fn number_of(env: &Env, b: &Bout, randomness: &BytesN<32>) -> BytesN<32> {
    let mut pre = Bytes::from_array(env, b"dohyo-quick");
    pre.append(&env.current_contract_address().to_xdr(env));
    pre.append(&b.a.clone().to_xdr(env));
    pre.extend_from_array(&b.n.to_be_bytes());
    pre.extend_from_array(&randomness.to_array());
    env.crypto().sha256(&pre).to_bytes()
}

/// What the number decides: the piece, 0 for the newest five minutes of the day, and whether the rise wins.
///
/// The number is a sha256. Bytes 0 to 7 choose the piece and the lowest bit of byte 31 chooses the direction. They
/// share no bit, so knowing one says nothing about the other. 2^64 isn't a multiple of 240: the first 16 pieces have
/// 76,861,433,640,456,466 numbers each and the others one less. That is a difference of one in 7 * 10^16, and it can't
/// favour a player at all, because in every single piece the direction decides between the two.
pub fn drawn(number: &BytesN<32>) -> (u64, bool) {
    let n = number.to_array();
    let piece = u64::from_be_bytes([n[0], n[1], n[2], n[3], n[4], n[5], n[6], n[7]]) % PIECES;
    (piece, n[31] & 1 == 1)
}

#[contractimpl]
impl QuickContract {
    /// `token`: the native XLM contract. `feed`: Reflector's crypto feed. `beacon`: Lathra's drand beacon. `coins`:
    /// what can be picked. All four are fixed for the life of the contract.
    pub fn __constructor(env: Env, token: Address, feed: Address, beacon: Address, coins: Vec<Symbol>) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage().instance().set(&Key::Feeds, &Vec::from_array(&env, [feed]));
        env.storage().instance().set(&Key::Beacon, &beacon);
        env.storage().instance().set(&Key::Coins, &coins);
        env.storage().instance().extend_ttl(KEEP, KEEP);
    }

    /// Opens a bout with a coin and a stake, and gives back its `n`. One at a time for each player, so an open one is
    /// always the player's last and can't be forgotten.
    pub fn open(env: Env, player: Address, coin: Symbol, stake: i128) -> Result<u32, Error> {
        player.require_auth();
        if stake < MIN_STAKE {
            return Err(Error::StakeTooSmall);
        }
        let last = opened(&env, &player);
        if last > 0 && load(&env, &player, last)?.status == Status::Open {
            return Err(Error::AlreadyOpen);
        }
        if !coins(&env).contains(&coin) {
            return Err(Error::UnknownCoin);
        }
        let n = last + 1;
        let count = Key::Opened(player.clone());
        env.storage().persistent().set(&count, &n);
        env.storage().persistent().extend_ttl(&count, KEEP, KEEP);
        save(
            &env,
            &Bout {
                a: player.clone(),
                n,
                a_coin: coin.clone(),
                b: None,
                b_coin: None,
                stake,
                status: Status::Open,
                opened_at: env.ledger().timestamp(),
                joined_at: 0,
                day_end: 0,
                draw_round: 0,
                number: BytesN::from_array(&env, &[0; 32]),
                start_ts: 0,
                rise: false,
                a_start: 0,
                a_end: 0,
                b_start: 0,
                b_end: 0,
                a_score: 0,
                b_score: 0,
                winner: None,
                over_at: 0,
                owed: Vec::new(&env),
            },
        );
        token(&env).transfer(&player, &env.current_contract_address(), &stake);
        Opened { opener: player, n, coin, stake }.publish(&env);
        Ok(n)
    }

    /// Joins with the same stake and another coin. Now, and not before, the day and the drand round are fixed, both from
    /// the ledger's time and never by the caller. The round isn't published yet (`LEAD_ROUNDS`).
    pub fn join(env: Env, opener: Address, n: u32, player: Address, coin: Symbol) -> Result<(), Error> {
        player.require_auth();
        let mut b = load(&env, &opener, n)?;
        if b.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if player == opener {
            return Err(Error::CannotFightYourself);
        }
        if coin == b.a_coin {
            return Err(Error::SameCoin);
        }
        if !coins(&env).contains(&coin) {
            return Err(Error::UnknownCoin);
        }
        let now = env.ledger().timestamp();
        b.draw_round = drand_round_at(now) + LEAD_ROUNDS;
        // The bell before the last one, because the oracle takes some seconds to publish.
        b.day_end = (now / RESOLUTION - 1) * RESOLUTION;
        b.b = Some(player.clone());
        b.b_coin = Some(coin.clone());
        b.joined_at = now;
        b.status = Status::Matched;
        save(&env, &b);
        token(&env).transfer(&player, &env.current_contract_address(), &b.stake);
        Joined { opener, n, player, coin, draw_round: b.draw_round, day_end: b.day_end }.publish(&env);
        Ok(())
    }

    /// Takes back the bout this player has open. Only the owner can, and at any time until somebody joins.
    pub fn take_back(env: Env, player: Address) -> Result<(), Error> {
        player.require_auth();
        let n = opened(&env, &player);
        let mut b = load(&env, &player, n)?;
        if b.status != Status::Open {
            return Err(Error::NotOpen);
        }
        b.status = Status::TakenBack;
        b.over_at = env.ledger().timestamp();
        save(&env, &b);
        token(&env).transfer(&env.current_contract_address(), &player, &b.stake);
        TakenBack { opener: player, n }.publish(&env);
        Ok(())
    }

    /// Finishes a bout: draws the minutes and the direction from the number, reads the four prices and pays, all in
    /// this call. Anybody may call it, and nobody can choose anything with it. `signature`: drand's for `draw_round`,
    /// if the beacon doesn't have it yet. The beacon then keeps the round in an entry of its own, for everybody.
    pub fn finish(env: Env, opener: Address, n: u32, signature: Option<BytesN<96>>) -> Result<Bout, Error> {
        let mut b = load(&env, &opener, n)?;
        match b.status {
            Status::Matched => {}
            Status::Open => return Err(Error::NotMatched),
            _ if !b.owed.is_empty() => return Ok(give_back(&env, b)),
            _ => return Err(Error::AlreadyOver),
        }
        let now = env.ledger().timestamp();
        // Asks nobody, so that it works even if the oracle or the beacon is broken.
        if now >= b.joined_at + TOO_LATE {
            return Ok(pay_back(&env, b, Status::TooLate));
        }
        let bc = beacon(&env);
        // First what the beacon knows already, then the signature. One that isn't drand's for this round gives nothing.
        let mut randomness = bc.randomness(&b.draw_round);
        if let (None, Some(sig)) = (&randomness, &signature) {
            randomness = bc.try_submit(&b.draw_round, sig).ok().and_then(|r| r.ok()).map(|r| r.randomness);
        }
        let Some(randomness) = randomness else {
            // If the beacon knows a later round, drand did give ours too and it can be brought. So the hour is no second
            // chance for a loser: the stakes go back only if nobody has brought ours or a later one in all that time.
            if now < b.joined_at + NUMBER_LATE || bc.latest() >= b.draw_round {
                return Err(Error::NumberPending);
            }
            return Ok(pay_back(&env, b, Status::NoNumber));
        };
        let number = number_of(&env, &b, &randomness);
        let (piece, rise) = drawn(&number);
        b.number = number;
        let status = fight(&env, &mut b, piece, rise);
        // A bell can be late on the oracle. Ending the bout now would let a loser who is quick turn it into a refund.
        if status == Status::NoPrice && now < b.joined_at + STALE_GRACE {
            return Err(Error::PricePending);
        }
        if status != Status::Won {
            return Ok(pay_back(&env, b, status));
        }
        b = over(&env, b, Status::Won);
        let winner = b.winner.clone().unwrap();
        token(&env).transfer(&env.current_contract_address(), &winner, &(b.stake * 2));
        Ok(b)
    }

    pub fn get(env: Env, opener: Address, n: u32) -> Result<Bout, Error> {
        load(&env, &opener, n)
    }

    /// How many bouts this player has opened. The last one is the only one that can still be open.
    pub fn opened(env: Env, player: Address) -> u32 {
        opened(&env, &player)
    }

    /// The bouts this player has opened, newest first, up to `limit` (max 25), below `before` (0 = from the newest).
    pub fn bouts_of(env: Env, player: Address, before: u32, limit: u32) -> Vec<Bout> {
        let last = opened(&env, &player);
        let mut n = if before == 0 || before > last { last + 1 } else { before };
        let mut out = Vec::new(&env);
        while n > 1 && out.len() < limit.min(25) {
            n -= 1;
            if let Ok(b) = load(&env, &player, n) {
                out.push_back(b);
            }
        }
        out
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }

    pub fn feed(env: Env) -> Address {
        feeds(&env).get(0).unwrap()
    }

    pub fn beacon(env: Env) -> Address {
        env.storage().instance().get(&Key::Beacon).unwrap()
    }

    /// The coins that can be picked.
    pub fn coins(env: Env) -> Vec<Symbol> {
        coins(&env)
    }
}

/// Fights the drawn piece in the drawn direction and writes prices, scores and the winner into the bout.
/// Turning `rise` round turns the sign of both scores, so it always turns the winner round.
fn fight(env: &Env, b: &mut Bout, piece: u64, rise: bool) -> Status {
    let end = b.day_end - piece * RESOLUTION;
    b.start_ts = end - RESOLUTION;
    b.rise = rise;
    let f = feeds(env);
    let (x, y) = (market(&b.a_coin), market(b.b_coin.as_ref().unwrap()));
    let prices = (
        price_at(env, &f, &x, b.start_ts),
        price_at(env, &f, &x, end),
        price_at(env, &f, &y, b.start_ts),
        price_at(env, &f, &y, end),
    );
    let (Some(a0), Some(a1), Some(b0), Some(b1)) = prices else {
        return Status::NoPrice;
    };
    (b.a_start, b.a_end, b.b_start, b.b_end) = (a0, a1, b0, b1);
    b.a_score = score(a0, a1, rise);
    b.b_score = score(b0, b1, rise);
    if b.a_score == b.b_score {
        return Status::Even;
    }
    b.winner = if b.a_score > b.b_score { Some(b.a.clone()) } else { b.b.clone() };
    Status::Won
}

/// Writes the end down. It comes before the money moves.
fn over(env: &Env, mut b: Bout, status: Status) -> Bout {
    b.status = status;
    b.over_at = env.ledger().timestamp();
    save(env, &b);
    Over {
        opener: b.a.clone(),
        n: b.n,
        status,
        winner: b.winner.clone(),
        start_ts: b.start_ts,
        rise: b.rise,
        a_score: b.a_score,
        b_score: b.b_score,
    }
    .publish(env);
    b
}

/// Ends the bout without a winner: both get exactly their own stake.
fn pay_back(env: &Env, mut b: Bout, status: Status) -> Bout {
    b.owed = Vec::from_array(env, [b.a.clone(), b.b.clone().unwrap()]);
    give_back(env, over(env, b, status))
}

/// Pays the stake back to everybody in `owed`. An account that can't receive (closed, or full of offers) stays in
/// there and doesn't hold up the other one.
fn give_back(env: &Env, mut b: Bout) -> Bout {
    let (t, me) = (token(env), env.current_contract_address());
    let mut left = Vec::new(env);
    for player in b.owed.iter() {
        if !matches!(t.try_transfer(&me, &player, &b.stake), Ok(Ok(()))) {
            left.push_back(player);
        }
    }
    b.owed = left;
    save(env, &b);
    b
}

#[cfg(test)]
mod test;
