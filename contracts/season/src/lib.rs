//! Agon Season: a weekly leaderboard the contract computes itself, with a prize pot anyone can fund.
//!
//! Nobody reports a score here. `record_clash(id)` and `record_royale(id)` read the finished fight from the
//! Clash and Royale contracts pinned at deploy time and turn it into points, once per fight. Anyone may call
//! them; the result is the same whoever does. If the game moved to new Clash and Royale contracts, the ones
//! before are pinned too, so a fight still running on them at the move scores like any other (`Before`). Points only ever go up, so the sorted top 50 kept on chain is
//! exact.
//!
//! House bots declare themselves with `declare_house`. A declared address never earns points and can never be
//! paid from the pot, a win against one is worth less than a win against a player, and the label is on chain
//! for every app to show.
//!
//! `sponsor` adds XLM to a season's pot. Two hours after the season ends anyone may `close` it: first, second
//! and third are paid 50/30/20 in that transaction, and whatever has no winner rolls into the running season.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
    String, Vec,
};

include!("../../shared/results.rs");

/// Points for beating a player, and for beating a declared house bot.
pub const WIN: u32 = 25;
pub const WIN_HOUSE: u32 = 10;
pub const DRAW: u32 = 5;
/// For finishing a fight you lost.
pub const FOUGHT: u32 = 3;
/// A royale winner's points per fighter outlasted.
pub const OUTLAST: u32 = 10;
pub const OUTLAST_HOUSE: u32 = 4;
/// Fights under 1 XLM a corner don't score.
pub const MIN_STAKE: i128 = 10_000_000;
/// The same two players score at most this many fights against each other per season.
pub const PAIR_CAP: u32 = 3;
/// A player scores at most this many royales per season.
pub const ROYALE_CAP: u32 = 3;
pub const BOARD: u32 = 50;
/// Time after a season's end to record its last fights before anyone may close it.
/// Longer than the Clash and Royale contracts' own one-hour stale-oracle grace.
pub const GRACE: u64 = 7_200;
pub const MIN_SPONSOR: i128 = 1_000_000;
pub const MAX_AHEAD: u64 = 12;
pub const MAX_SPONSORS: u32 = 30;
pub const MAX_NAME: u32 = 24;
/// 1st, 2nd and 3rd place, in percent of the pot.
pub const SHARES: [i128; 3] = [50, 30, 20];

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 60 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The Clash or Royale contract has no such fight.
    NoSuchFight = 1,
    /// The fight has not been settled yet.
    NotFinal = 2,
    AlreadyRecorded = 3,
    /// The season this belongs to has been closed, or was scored by the Season contract before this one.
    SeasonClosed = 4,
    /// close() before the season's end plus GRACE.
    TooEarly = 5,
    AmountTooSmall = 6,
    /// Only the running season and the next MAX_AHEAD can be sponsored.
    BadSeason = 7,
    BadName = 8,
    /// An address that already scored can't turn itself into a house bot.
    AlreadyScored = 9,
    BadLength = 10,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RoyaleStatus {
    Open,
    Live,
    Finished,
    Cancelled,
    Void,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entry {
    pub player: Address,
    pub slot: u32,
    pub picked: bool,
    pub start_price: i128,
    pub last_price: i128,
    pub score: i128,
    pub out_round: u32,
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
    pub status: RoyaleStatus,
    pub commit_id: u64,
    pub draw_round: u64,
    pub seed: BytesN<32>,
    pub round: u32,
    pub winner: Option<Address>,
}

#[contractclient(name = "RoyaleClient")]
pub trait RoyaleReads {
    fn get(env: Env, id: u64) -> Royale;
}

/// One player's season. Points never go down.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Standing {
    pub player: Address,
    pub points: u32,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    /// Royales won.
    pub crowns: u32,
    /// Fights that counted.
    pub fights: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Share {
    pub who: Address,
    pub amount: i128,
}

/// What `close` did: who was paid, and what rolled into the running season.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Closing {
    pub paid: Vec<Share>,
    pub rolled: i128,
    pub into: u64,
    pub closed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Summary {
    pub season: u64,
    pub start_ts: u64,
    pub end_ts: u64,
    /// close() works from here on.
    pub closes_at: u64,
    pub pot: i128,
    pub sponsors: Vec<Share>,
    /// 0 while the season is still open; then what `close` paid and rolled over.
    pub closed_at: u64,
    pub paid: Vec<Share>,
    pub rolled: i128,
}

/// The Clash and Royale contracts the game used before this one's. The new ones number their fights from above the
/// old ones, so a number is always one fight, and says which contract has it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Before {
    pub clash: Address,
    pub royale: Address,
    /// Lower numbers than these are read from the contracts before.
    pub first_clash: u64,
    pub first_royale: u64,
    /// The first season this contract scores. Earlier ones belong to the Season contract before it.
    pub first_season: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Clash,
    Royale,
    Before,
    Length,
    ClashDone(u64),
    RoyaleDone(u64),
    House(Address),
    Score(u64, Address),
    Board(u64),
    Pair(u64, Address, Address),
    Royales(u64, Address),
    Pot(u64),
    Sponsors(u64),
    Closing(u64),
}

#[contractevent(topics = ["season", "score"])]
pub struct Scored {
    #[topic]
    pub season: u64,
    #[topic]
    pub player: Address,
    pub added: u32,
    pub points: u32,
}

/// `counted` is false for a fight that scored nothing (stale, too small, bots only, or over a cap).
#[contractevent(topics = ["season", "record"])]
pub struct Recorded {
    #[topic]
    pub season: u64,
    pub royale: bool,
    pub id: u64,
    pub counted: bool,
}

#[contractevent(topics = ["season", "sponsor"])]
pub struct Sponsored {
    #[topic]
    pub season: u64,
    pub from: Address,
    pub amount: i128,
    pub pot: i128,
}

#[contractevent(topics = ["season", "close"])]
pub struct Closed {
    #[topic]
    pub season: u64,
    pub paid: i128,
    pub rolled: i128,
}

#[contractevent(topics = ["season", "house"])]
pub struct HouseDeclared {
    #[topic]
    pub bot: Address,
    pub name: String,
}

#[contract]
pub struct SeasonContract;

fn inst<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key) -> T {
    env.storage().instance().get(key).unwrap()
}

fn put<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, v: &V) {
    env.storage().persistent().set(key, v);
    env.storage().persistent().extend_ttl(key, KEEP, KEEP);
}

fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key) -> Option<T> {
    env.storage().persistent().get(key)
}

fn has(env: &Env, key: &Key) -> bool {
    env.storage().persistent().has(key)
}

fn is_house(env: &Env, who: &Address) -> bool {
    has(env, &Key::House(who.clone()))
}

fn season_at(env: &Env, ts: u64) -> u64 {
    ts / inst::<u64>(env, &Key::Length)
}

fn before(env: &Env) -> Option<Before> {
    env.storage().instance().get(&Key::Before)
}

/// Whether a season is this contract's to score: not one from before it, and not closed yet.
fn is_open(env: &Env, season: u64) -> bool {
    before(env).map_or(true, |b| season >= b.first_season) && !has(env, &Key::Closing(season))
}

fn blank(player: &Address) -> Standing {
    Standing { player: player.clone(), points: 0, wins: 0, losses: 0, draws: 0, crowns: 0, fights: 0 }
}

fn pot(env: &Env, season: u64) -> i128 {
    get(env, &Key::Pot(season)).unwrap_or(0)
}

/// Stores a player's new score and moves them to their place in the sorted top list.
/// Someone who only draws level stays behind whoever got there first.
fn place(env: &Env, season: u64, s: &Standing, added: u32) {
    put(env, &Key::Score(season, s.player.clone()), s);
    let bk = Key::Board(season);
    let mut board: Vec<Standing> = get(env, &bk).unwrap_or(Vec::new(env));
    if let Some(i) = board.iter().position(|x| x.player == s.player) {
        board.remove(i as u32);
    }
    let at = board.iter().position(|x| x.points < s.points).map(|i| i as u32).unwrap_or(board.len());
    if at < BOARD {
        board.insert(at, s.clone());
        if board.len() > BOARD {
            board.pop_back();
        }
    }
    put(env, &bk, &board);
    Scored { season, player: s.player.clone(), added, points: s.points }.publish(env);
}

fn score_of(env: &Env, season: u64, who: &Address) -> Standing {
    get(env, &Key::Score(season, who.clone())).unwrap_or(blank(who))
}

/// Counts one more fight between two players this season; false once they are over the cap.
fn under_pair_cap(env: &Env, season: u64, a: &Address, b: &Address) -> bool {
    let key = if a < b { Key::Pair(season, a.clone(), b.clone()) } else { Key::Pair(season, b.clone(), a.clone()) };
    let n: u32 = get(env, &key).unwrap_or(0);
    if n >= PAIR_CAP {
        return false;
    }
    put(env, &key, &(n + 1));
    true
}

#[contractimpl]
impl SeasonContract {
    /// `clash` and `royale` are the only contracts results are read from; `length` is the season in seconds
    /// (one week on the main instance, the same weeks the Rooms contract uses). `before`: the contracts the game
    /// moved from, if any.
    pub fn __constructor(
        env: Env,
        token: Address,
        clash: Address,
        royale: Address,
        length: u64,
        before: Option<Before>,
    ) -> Result<(), Error> {
        if length < BOUNDARY || length % BOUNDARY != 0 {
            return Err(Error::BadLength);
        }
        let s = env.storage().instance();
        s.set(&Key::Token, &token);
        s.set(&Key::Clash, &clash);
        s.set(&Key::Royale, &royale);
        s.set(&Key::Length, &length);
        if let Some(b) = before {
            s.set(&Key::Before, &b);
        }
        s.extend_ttl(KEEP, KEEP);
        Ok(())
    }

    /// Marks the caller as a house bot, for good. It earns no points and no prize from then on.
    pub fn declare_house(env: Env, bot: Address, name: String) -> Result<(), Error> {
        bot.require_auth();
        if name.len() == 0 || name.len() > MAX_NAME {
            return Err(Error::BadName);
        }
        let now = season_at(&env, env.ledger().timestamp());
        for s in now.saturating_sub(1)..=now {
            if has(&env, &Key::Score(s, bot.clone())) && !has(&env, &Key::Closing(s)) {
                return Err(Error::AlreadyScored);
            }
        }
        put(&env, &Key::House(bot.clone()), &name);
        HouseDeclared { bot, name }.publish(&env);
        Ok(())
    }

    /// Scores a finished clash, once. Returns false if it finished but scored nothing.
    pub fn record_clash(env: Env, id: u64) -> Result<bool, Error> {
        let done = Key::ClashDone(id);
        if has(&env, &done) {
            return Err(Error::AlreadyRecorded);
        }
        let from = match before(&env) {
            Some(b) if id < b.first_clash => b.clash,
            _ => inst(&env, &Key::Clash),
        };
        let c = match ClashClient::new(&env, &from).try_get(&id) {
            Ok(Ok(c)) => c,
            _ => return Err(Error::NoSuchFight),
        };
        let (a, b) = match (c.status, c.joiner.clone()) {
            (ClashStatus::Settled, Some(j)) | (ClashStatus::Refunded, Some(j)) => (c.creator.clone(), j),
            _ => return Err(Error::NotFinal),
        };
        // The season comes from the fight's own final boundary, so settling late can't move it.
        let season = season_at(&env, c.start_ts + BOUNDARY * c.rounds as u64);
        if !is_open(&env, season) {
            return Err(Error::SeasonClosed);
        }
        put(&env, &done, &true);
        env.storage().instance().extend_ttl(KEEP, KEEP);
        let (ha, hb) = (is_house(&env, &a), is_house(&env, &b));
        let counted = !c.stale && c.stake >= MIN_STAKE && !(ha && hb) && under_pair_cap(&env, season, &a, &b);
        if counted {
            for (who, house, rival_house) in [(&a, ha, hb), (&b, hb, ha)] {
                if house {
                    continue;
                }
                let mut s = score_of(&env, season, who);
                let add = match &c.winner {
                    Some(w) if w == who => {
                        s.wins += 1;
                        if rival_house { WIN_HOUSE } else { WIN }
                    }
                    Some(_) => {
                        s.losses += 1;
                        FOUGHT
                    }
                    None => {
                        s.draws += 1;
                        DRAW
                    }
                };
                s.points += add;
                s.fights += 1;
                place(&env, season, &s, add);
            }
        }
        Recorded { season, royale: false, id, counted }.publish(&env);
        Ok(counted)
    }

    /// Scores a finished royale, once. Returns false if it finished but scored nothing.
    pub fn record_royale(env: Env, id: u64) -> Result<bool, Error> {
        let done = Key::RoyaleDone(id);
        if has(&env, &done) {
            return Err(Error::AlreadyRecorded);
        }
        let from = match before(&env) {
            Some(b) if id < b.first_royale => b.royale,
            _ => inst(&env, &Key::Royale),
        };
        let r = match RoyaleClient::new(&env, &from).try_get(&id) {
            Ok(Ok(r)) => r,
            _ => return Err(Error::NoSuchFight),
        };
        let winner = match (r.status, r.winner.clone()) {
            (RoyaleStatus::Finished, Some(w)) => w,
            _ => return Err(Error::NotFinal),
        };
        let season = season_at(&env, r.start_ts + BOUNDARY * r.round as u64);
        if !is_open(&env, season) {
            return Err(Error::SeasonClosed);
        }
        put(&env, &done, &true);
        env.storage().instance().extend_ttl(KEEP, KEEP);
        let mut counted = false;
        if r.stake >= MIN_STAKE {
            // What the winner earns: each fighter outlasted, house bots for less.
            let mut prize = 0;
            for e in r.entries.iter() {
                if e.player != winner {
                    prize += if is_house(&env, &e.player) { OUTLAST_HOUSE } else { OUTLAST };
                }
            }
            for e in r.entries.iter() {
                if is_house(&env, &e.player) {
                    continue;
                }
                let ck = Key::Royales(season, e.player.clone());
                let n: u32 = get(&env, &ck).unwrap_or(0);
                if n >= ROYALE_CAP {
                    continue;
                }
                put(&env, &ck, &(n + 1));
                let mut s = score_of(&env, season, &e.player);
                let add = if e.player == winner {
                    s.crowns += 1;
                    prize
                } else {
                    FOUGHT
                };
                s.points += add;
                s.fights += 1;
                place(&env, season, &s, add);
                counted = true;
            }
        }
        Recorded { season, royale: true, id, counted }.publish(&env);
        Ok(counted)
    }

    /// Adds XLM to a season's pot. Anyone can; nobody can take it back out.
    pub fn sponsor(env: Env, from: Address, season: u64, amount: i128) -> Result<i128, Error> {
        from.require_auth();
        if amount < MIN_SPONSOR {
            return Err(Error::AmountTooSmall);
        }
        let now = season_at(&env, env.ledger().timestamp());
        if season < now || season > now + MAX_AHEAD {
            return Err(Error::BadSeason);
        }
        token::TokenClient::new(&env, &inst(&env, &Key::Token)).transfer(&from, &env.current_contract_address(), &amount);
        let total = pot(&env, season) + amount;
        put(&env, &Key::Pot(season), &total);
        let sk = Key::Sponsors(season);
        let mut list: Vec<Share> = get(&env, &sk).unwrap_or(Vec::new(&env));
        if let Some(i) = list.iter().position(|x| x.who == from) {
            let mut s = list.get(i as u32).unwrap();
            s.amount += amount;
            list.set(i as u32, s);
            put(&env, &sk, &list);
        } else if list.len() < MAX_SPONSORS {
            list.push_back(Share { who: from.clone(), amount });
            put(&env, &sk, &list);
        }
        env.storage().instance().extend_ttl(KEEP, KEEP);
        Sponsored { season, from, amount, pot: total }.publish(&env);
        Ok(total)
    }

    /// Pays a finished season's top three and closes it for good. Anyone may call it.
    pub fn close(env: Env, season: u64) -> Result<Closing, Error> {
        let ck = Key::Closing(season);
        if !is_open(&env, season) {
            return Err(Error::SeasonClosed);
        }
        let len: u64 = inst(&env, &Key::Length);
        let now = env.ledger().timestamp();
        if now < (season + 1) * len + GRACE {
            return Err(Error::TooEarly);
        }
        let total = pot(&env, season);
        let into = season_at(&env, now);
        let tk = token::TokenClient::new(&env, &inst(&env, &Key::Token));
        let me = env.current_contract_address();
        let board: Vec<Standing> = get(&env, &Key::Board(season)).unwrap_or(Vec::new(&env));
        let mut paid = Vec::new(&env);
        let mut sum = 0;
        if total > 0 {
            for (i, pct) in SHARES.iter().enumerate() {
                let Some(s) = board.get(i as u32) else { break };
                let amount = total * pct / 100;
                // An account that can't receive must not hold up everyone else's prize.
                if amount > 0 && matches!(tk.try_transfer(&me, &s.player, &amount), Ok(Ok(()))) {
                    sum += amount;
                    paid.push_back(Share { who: s.player, amount });
                }
            }
        }
        let rolled = total - sum;
        if rolled > 0 {
            put(&env, &Key::Pot(into), &(pot(&env, into) + rolled));
        }
        let closing = Closing { paid, rolled, into, closed_at: now };
        put(&env, &ck, &closing);
        env.storage().instance().extend_ttl(KEEP, KEEP);
        Closed { season, paid: sum, rolled }.publish(&env);
        Ok(closing)
    }

    /// The season running now.
    pub fn season(env: Env) -> u64 {
        season_at(&env, env.ledger().timestamp())
    }

    pub fn length(env: Env) -> u64 {
        inst(&env, &Key::Length)
    }

    pub fn summary(env: Env, season: u64) -> Summary {
        let len: u64 = inst(&env, &Key::Length);
        let c = get::<Closing>(&env, &Key::Closing(season)).unwrap_or(Closing {
            paid: Vec::new(&env),
            rolled: 0,
            into: 0,
            closed_at: 0,
        });
        Summary {
            season,
            start_ts: season * len,
            end_ts: (season + 1) * len,
            closes_at: (season + 1) * len + GRACE,
            pot: pot(&env, season),
            sponsors: get(&env, &Key::Sponsors(season)).unwrap_or(Vec::new(&env)),
            closed_at: c.closed_at,
            paid: c.paid,
            rolled: c.rolled,
        }
    }

    /// The season's top 50, best first.
    pub fn board(env: Env, season: u64) -> Vec<Standing> {
        get(&env, &Key::Board(season)).unwrap_or(Vec::new(&env))
    }

    pub fn score(env: Env, season: u64, who: Address) -> Standing {
        score_of(&env, season, &who)
    }

    /// Which of these clashes (or royales) have been recorded, in order.
    pub fn recorded(env: Env, royale: bool, ids: Vec<u64>) -> Vec<bool> {
        let mut out = Vec::new(&env);
        for id in ids.iter() {
            out.push_back(has(&env, &if royale { Key::RoyaleDone(id) } else { Key::ClashDone(id) }));
        }
        out
    }

    /// The house-bot name of each address, None for a player. At most 50 per call.
    pub fn house_names(env: Env, who: Vec<Address>) -> Vec<Option<String>> {
        let mut out = Vec::new(&env);
        for a in who.iter().take(50) {
            out.push_back(get::<String>(&env, &Key::House(a)));
        }
        out
    }

    /// The Clash and Royale contracts results are read from.
    pub fn sources(env: Env) -> (Address, Address) {
        (inst(&env, &Key::Clash), inst(&env, &Key::Royale))
    }

    /// The contracts before those two, and up to which number and season they count.
    pub fn before(env: Env) -> Option<Before> {
        before(&env)
    }
}

#[cfg(test)]
mod test;
