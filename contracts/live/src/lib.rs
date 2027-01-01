//! Dohyo live bout: two coins race for 60 seconds on live prices, and the one that did better wins both stakes.
//!
//! Each of the two players picks a coin and puts in the same stake. Once the second one has joined, the contract fixes when
//! the race starts: 10 to 12 seconds later by the ledger's time. So both picks are written down before the opening price
//! exists. It ends 60 seconds after that. There is no random number anywhere.
//!
//! The prices come from three reporters. Each of them watches one exchange and signs, at least every two seconds, what it
//! shows (`Tick`). Nothing of that is sent to Stellar. Whoever finishes a bout brings the signed words for its first and its last
//! second along, and the contract checks the signatures, the time and that they were made for this contract. Anybody can do
//! that, and nobody can choose anything with it.
//!
//! What counts is how far a coin went on one and the same exchange, and of the three exchanges the middle one. Exchanges
//! differ by a few hundredths of a percent in what a coin costs, which is as much as a coin moves in a minute. So the price
//! of one is never set against the price of another.
//!
//! There is no fee, no owner and no way to change the code or the reporters. Money leaves in three ways only: both stakes
//! to the winner, each stake back to who gave it, or an open bout's stake back to its owner (docs/LIVE.md has the list).
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address, Bytes, BytesN, Env, Map,
    Symbol, Vec,
};

/// 0.1 XLM, as in the fights.
pub const MIN_STAKE: i128 = 1_000_000;
/// The reporters sign at every second that can be divided by this.
pub const TICK: u64 = 2;
/// The race starts at the first tick more than this many seconds after the ledger of the join. Whoever joins may not know
/// the opening price, so a ledger's time may be behind the real one by so much.
pub const LEAD: u64 = 10;
/// How long the coins race.
pub const LENGTH: u64 = 60;
/// A ledger's time is a few seconds old when a call reaches it. The reporters sign a second only once it is there, so the
/// last price may be brought this much before the ledger's own time has got to it.
pub const AHEAD: u64 = 10;
/// For this long after the end all three reports are needed. So nobody can leave out the one that is bad for them. After
/// that two are enough, for the case that a reporter is gone.
pub const ALL_THREE: u64 = 60;
/// A bout that nobody could finish for an hour goes back to both. That asks nobody for anything, so no stake can ever hang
/// on the reporters.
pub const TOO_LATE: u64 = 3_600;
/// A score of 1_000_000_000 is a move of +100%.
pub const SCORE_SCALE: i128 = 1_000_000_000;
/// Prices have 14 decimals. A report with one outside of these bounds has no price for that coin.
pub const MAX_PRICE: i128 = 100_000_000_000_000_000_000_000;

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
    /// The 60 seconds aren't over yet.
    StillRacing = 10,
    /// These prices are from another second than the bout's first or last one.
    WrongTime = 11,
    /// There is no such reporter, or one reported twice.
    WrongReporter = 12,
    /// For a minute after the end all three reports are needed, and later two.
    MissingReports = 13,
    /// Two of the reports are there, but not two that have both coins at both ends.
    MissingPrices = 14,
    /// An hour has gone by. Now `call_off` gives both stakes back.
    TooLate = 15,
    /// `call_off` works from an hour after the end.
    TooEarly = 16,
    /// The contract is made with three reporters with different keys.
    BadReporters = 17,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    /// Waits for a rival. Only its owner can take it back.
    Open,
    /// Both are in. The race is about to start, runs, or waits to be finished.
    Matched,
    /// Over: the winner has both stakes.
    Won,
    /// Over, both have their stake back: both coins did exactly alike.
    Even,
    /// Over, both have their stake back: all three reporters say that fewer than two exchanges had all the prices.
    NoPrice,
    /// Over, both have their stake back: nobody could finish it for an hour.
    TooLate,
    /// Taken back by its owner before anybody joined.
    TakenBack,
}

/// Who signs, and which exchange that one watches.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reporter {
    pub name: Symbol,
    pub key: BytesN<32>,
}

/// What one reporter says its exchange showed. A coin without a price there is left out, and a reporter whose exchange shows
/// nothing signs an empty list. So a report that isn't there is always one that somebody kept back or that was never made.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    /// Its place in `reporters`.
    pub by: u32,
    pub prices: Map<Symbol, i128>,
    /// ed25519 over `message`.
    pub sig: BytesN<64>,
}

/// The reports of one second.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tick {
    pub at: u64,
    pub reports: Vec<Report>,
}

/// What one exchange showed at both ends, as it was signed.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Seen {
    pub name: Symbol,
    pub a_start: i128,
    pub a_end: i128,
    pub b_start: i128,
    pub b_end: i128,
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
    /// The first and the last second of the race. Fixed at the join, 0 until then.
    pub start_ts: u64,
    pub end_ts: u64,
    /// What decided: every exchange that had both coins at both ends.
    pub seen: Vec<Seen>,
    /// How far each coin went, SCORE_SCALE = 100%. The higher one wins.
    pub a_score: i128,
    pub b_score: i128,
    pub winner: Option<Address>,
    pub over_at: u64,
    /// Who couldn't be given the stake back, because the account can't receive right now. `call_off` tries again.
    pub owed: Vec<Address>,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Reporters,
    Coins,
    /// How many bouts this player has opened.
    Opened(Address),
    Bout(Address, u32),
}

// Every event names the bout: who opened it is a topic, so one player's bouts can be asked for, and `n` is in the data.

#[contractevent(topics = ["live", "open"])]
pub struct Opened {
    #[topic]
    pub opener: Address,
    pub n: u32,
    pub coin: Symbol,
    pub stake: i128,
}

#[contractevent(topics = ["live", "join"])]
pub struct Joined {
    #[topic]
    pub opener: Address,
    pub n: u32,
    pub player: Address,
    pub coin: Symbol,
    pub start_ts: u64,
    pub end_ts: u64,
}

#[contractevent(topics = ["live", "over"])]
pub struct Over {
    #[topic]
    pub opener: Address,
    pub n: u32,
    pub status: Status,
    pub winner: Option<Address>,
    pub a_score: i128,
    pub b_score: i128,
}

#[contractevent(topics = ["live", "back"])]
pub struct TakenBack {
    #[topic]
    pub opener: Address,
    pub n: u32,
}

#[contract]
pub struct LiveContract;

fn token(env: &Env) -> token::TokenClient<'_> {
    let id: Address = env.storage().instance().get(&Key::Token).unwrap();
    token::TokenClient::new(env, &id)
}

fn coins(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&Key::Coins).unwrap()
}

fn reporters(env: &Env) -> Vec<Reporter> {
    env.storage().instance().get(&Key::Reporters).unwrap()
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

/// The first second of a race that was joined at `joined`.
pub fn start_after(joined: u64) -> u64 {
    ((joined + LEAD) / TICK + 1) * TICK
}

/// What a reporter signs: for which network and contract, which second, and every price.
fn message(env: &Env, at: u64, prices: &Map<Symbol, i128>) -> Bytes {
    (Symbol::new(env, "dohyo_tick"), env.ledger().network_id(), env.current_contract_address(), at, prices.clone()).to_xdr(env)
}

/// Checks every signature of a tick and sorts the prices by reporter. A signature that isn't right ends the whole call.
fn hear(env: &Env, who: &Vec<Reporter>, tick: &Tick, at: u64) -> Result<[Option<Map<Symbol, i128>>; 3], Error> {
    if tick.at != at {
        return Err(Error::WrongTime);
    }
    let mut heard = [None, None, None];
    for r in tick.reports.iter() {
        let Some(reporter) = who.get(r.by) else { return Err(Error::WrongReporter) };
        let place = &mut heard[r.by as usize];
        if place.is_some() {
            return Err(Error::WrongReporter);
        }
        env.crypto().ed25519_verify(&reporter.key, &message(env, at, &r.prices), &r.sig);
        *place = Some(r.prices);
    }
    Ok(heard)
}

fn price(prices: &Map<Symbol, i128>, coin: &Symbol) -> Option<i128> {
    prices.get(coin.clone()).filter(|p| *p > 0 && *p <= MAX_PRICE)
}

fn moved(start: i128, end: i128) -> i128 {
    (end - start) * SCORE_SCALE / start
}

/// The middle one of three, or halfway between two.
fn middle(moves: &Vec<i128>) -> i128 {
    let m = |i| moves.get(i).unwrap();
    if moves.len() == 2 {
        return (m(0) + m(1)) / 2;
    }
    m(0).max(m(1)).min(m(0).min(m(1)).max(m(2)))
}

#[contractimpl]
impl LiveContract {
    /// `token`: the native XLM contract. `coins`: what can be picked. `reporters`: who signs the prices. All of it is
    /// fixed for the life of the contract. If a reporter's key is lost, open bouts go back and a new contract is made.
    pub fn __constructor(env: Env, token: Address, coins: Vec<Symbol>, reporters: Vec<Reporter>) -> Result<(), Error> {
        let key = |i| reporters.get(i).map(|r: Reporter| r.key);
        if reporters.len() != 3 || key(0) == key(1) || key(1) == key(2) || key(0) == key(2) {
            return Err(Error::BadReporters);
        }
        env.storage().instance().set(&Key::Token, &token);
        env.storage().instance().set(&Key::Coins, &coins);
        env.storage().instance().set(&Key::Reporters, &reporters);
        env.storage().instance().extend_ttl(KEEP, KEEP);
        Ok(())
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
                start_ts: 0,
                end_ts: 0,
                seen: Vec::new(&env),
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

    /// Joins with the same stake and another coin. Now both picks are fixed, and with them the two seconds whose prices
    /// decide. They come from the ledger's time, never from the caller, and both are still to come.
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
        b.b = Some(player.clone());
        b.b_coin = Some(coin.clone());
        b.joined_at = env.ledger().timestamp();
        b.start_ts = start_after(b.joined_at);
        b.end_ts = b.start_ts + LENGTH;
        b.status = Status::Matched;
        save(&env, &b);
        token(&env).transfer(&player, &env.current_contract_address(), &b.stake);
        Joined { opener, n, player, coin, start_ts: b.start_ts, end_ts: b.end_ts }.publish(&env);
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

    /// Finishes a race with the signed prices of its first and its last second, and pays in the same call. Anybody may
    /// call it. In the minute after the end there is one possible result only, whoever calls. Later two reports are enough,
    /// so a caller could choose which ones (`ALL_THREE`): our keeper finishes within seconds.
    pub fn finish(env: Env, opener: Address, n: u32, first: Tick, last: Tick) -> Result<Bout, Error> {
        let mut b = load(&env, &opener, n)?;
        match b.status {
            Status::Matched => {}
            Status::Open => return Err(Error::NotMatched),
            _ => return Err(Error::AlreadyOver),
        }
        let now = env.ledger().timestamp();
        if now + AHEAD < b.end_ts {
            return Err(Error::StillRacing);
        }
        if now >= b.end_ts + TOO_LATE {
            return Err(Error::TooLate);
        }
        let who = reporters(&env);
        let start = hear(&env, &who, &first, b.start_ts)?;
        let end = hear(&env, &who, &last, b.end_ts)?;
        let fewest = first.reports.len().min(last.reports.len());
        if fewest < 2 || (fewest < 3 && now < b.end_ts + ALL_THREE) {
            return Err(Error::MissingReports);
        }
        let status = race(&env, &mut b, &who, &start, &end);
        // That an exchange has no price is only known if its reporter says so at both ends.
        if status == Status::NoPrice && fewest < 3 {
            return Err(Error::MissingPrices);
        }
        if status != Status::Won {
            return Ok(pay_back(&env, b, status));
        }
        b = over(&env, b, Status::Won);
        let winner = b.winner.clone().unwrap();
        token(&env).transfer(&env.current_contract_address(), &winner, &(b.stake * 2));
        Ok(b)
    }

    /// Gives both their stake back if nobody could finish the race for an hour. It needs no price and no signature, and
    /// anybody may call it. If an account couldn't receive, calling it again tries again.
    pub fn call_off(env: Env, opener: Address, n: u32) -> Result<Bout, Error> {
        let b = load(&env, &opener, n)?;
        match b.status {
            Status::Matched => {}
            Status::Open => return Err(Error::NotMatched),
            _ if !b.owed.is_empty() => return Ok(give_back(&env, b)),
            _ => return Err(Error::AlreadyOver),
        }
        if env.ledger().timestamp() < b.end_ts + TOO_LATE {
            return Err(Error::TooEarly);
        }
        Ok(pay_back(&env, b, Status::TooLate))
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

    /// The coins that can be picked.
    pub fn coins(env: Env) -> Vec<Symbol> {
        coins(&env)
    }

    /// Who signs the prices, in the order that `Report.by` means.
    pub fn reporters(env: Env) -> Vec<Reporter> {
        reporters(&env)
    }
}

/// Writes what the exchanges showed, both scores and the winner into the bout.
fn race(env: &Env, b: &mut Bout, who: &Vec<Reporter>, start: &[Option<Map<Symbol, i128>>; 3], end: &[Option<Map<Symbol, i128>>; 3]) -> Status {
    let (x, y) = (b.a_coin.clone(), b.b_coin.clone().unwrap());
    let (mut xs, mut ys) = (Vec::new(env), Vec::new(env));
    for (i, reporter) in who.iter().enumerate() {
        let (Some(s), Some(e)) = (&start[i], &end[i]) else { continue };
        let (Some(a0), Some(a1), Some(b0), Some(b1)) = (price(s, &x), price(e, &x), price(s, &y), price(e, &y)) else { continue };
        b.seen.push_back(Seen { name: reporter.name, a_start: a0, a_end: a1, b_start: b0, b_end: b1 });
        xs.push_back(moved(a0, a1));
        ys.push_back(moved(b0, b1));
    }
    if b.seen.len() < 2 {
        return Status::NoPrice;
    }
    (b.a_score, b.b_score) = (middle(&xs), middle(&ys));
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
    Over { opener: b.a.clone(), n: b.n, status, winner: b.winner.clone(), a_score: b.a_score, b_score: b.b_score }.publish(env);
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
