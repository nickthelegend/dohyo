extern crate std;
use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{storage::Persistent as _, Events as _},
    Env, Event,
};
use std::vec::Vec as StdVec;

include!("../../shared/testkit.rs");

/// Lathra's deployed beacon, fetched from testnet (CDZBPWVZ…U3ZD7, wasm 33dabd73…).
mod lathra {
    soroban_sdk::contractimport!(file = "../fixtures/lathra_beacon.wasm");
}

/// A real drand quicknet round, the one a join at `at` waits for.
struct Draw {
    at: u64,
    round: u64,
    sig: [u8; 96],
    randomness: [u8; 32],
}

/// 20 hours of prices Reflector really published for BTC, ETH, XLM and SOL (pnpm fixtures:quick).
struct Day {
    start: u64,
    end: u64,
    prices: StdVec<[i128; 4]>,
    draws: StdVec<Draw>,
}

fn hex(s: &str) -> StdVec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn day() -> Day {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/quick-day.json")).unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let price = |coin: &str, i: usize| v["prices"][coin][i].as_str().unwrap().parse::<i128>().unwrap();
    Day {
        start: v["day_start"].as_u64().unwrap(),
        end: v["day_end"].as_u64().unwrap(),
        prices: (0..=PIECES as usize).map(|i| CRYPTO.map(|c| price(c, i))).collect(),
        draws: v["joins"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| Draw {
                at: r["joined_at"].as_u64().unwrap(),
                round: r["round"].as_u64().unwrap(),
                sig: hex(r["signature_uncompressed"].as_str().unwrap()).try_into().unwrap(),
                randomness: hex(r["randomness"].as_str().unwrap()).try_into().unwrap(),
            })
            .collect(),
    }
}

struct T {
    k: Kit,
    c: QuickContractClient<'static>,
    id: Address,
    beacon: lathra::Client<'static>,
    d: Day,
}

/// The real oracle with that day in it. `hole`: this bell stays without a price for this coin.
fn setup_with(d: Day, hole: Option<(u64, usize)>) -> T {
    setup_in(Kit::new(), d, hole)
}

fn setup_in(k: Kit, d: Day, hole: Option<(u64, usize)>) -> T {
    for (i, row) in d.prices.iter().enumerate() {
        let ts = d.start + i as u64 * RESOLUTION;
        let p: StdVec<Option<i128>> = (0..4).map(|c| if hole == Some((ts, c)) { None } else { Some(row[c]) }).collect();
        k.push_at(&k.crypto, ts, &p);
    }
    k.at(d.draws[0].at);
    let beacon_id = k.env.register(lathra::WASM, ());
    let coins = soroban_sdk::Vec::from_array(&k.env, CRYPTO.map(|c| Symbol::new(&k.env, c)));
    let id = k.env.register(QuickContract, (k.xlm.clone(), k.crypto.clone(), beacon_id.clone(), coins));
    let c = QuickContractClient::new(&k.env, &id);
    let beacon = lathra::Client::new(&k.env, &beacon_id);
    T { k, c, id, beacon, d }
}

fn setup() -> T {
    setup_with(day(), None)
}

impl T {
    fn coin(&self, i: usize) -> Symbol {
        Symbol::new(&self.k.env, CRYPTO[i])
    }
    fn sig(&self, i: usize) -> Option<BytesN<96>> {
        Some(BytesN::from_array(&self.k.env, &self.d.draws[i].sig))
    }
    /// Two new players with 10 XLM each, `stake` XLM a side, joined at the moment of draw `i`. It is a's bout 1.
    fn matched(&self, i: usize, coins: (usize, usize), stake: i128) -> (Address, Address) {
        let (a, b) = (self.k.player(10), self.k.player(10));
        self.k.at(self.d.draws[i].at);
        assert_eq!(self.c.open(&a, &self.coin(coins.0), &(stake * XLM)), 1);
        self.c.join(&a, &1, &b, &self.coin(coins.1));
        (a, b)
    }
    fn money(&self, a: &Address, b: &Address) -> (i128, i128, i128) {
        (self.k.balance(a), self.k.balance(b), self.k.balance(&self.id))
    }
    /// The price in the fixture at a bell.
    fn price(&self, ts: u64, coin: usize) -> i128 {
        self.d.prices[((ts - self.d.start) / RESOLUTION) as usize][coin]
    }
}

#[test]
fn the_number_draws_the_minutes_and_the_direction_and_the_winner_is_paid_in_the_same_call() {
    let t = setup();
    let (mut rises, mut firsts) = (0, 0);
    for i in 0..t.d.draws.len() {
        let coins = (i % 4, (i + 1 + i / 4) % 4);
        let (a, b) = t.matched(i, coins, 2);
        assert_eq!(t.money(&a, &b), (8 * XLM, 8 * XLM, 4 * XLM));
        let m = t.c.get(&a, &1);
        assert_eq!((m.status, m.draw_round, m.day_end), (Status::Matched, t.d.draws[i].round, t.d.end));
        t.k.at(t.d.draws[i].at + 12);
        let r = t.c.finish(&a, &1, &t.sig(i));
        assert_eq!(r, t.c.get(&a, &1));
        // The number is sha256("dohyo-quick" || contract || opener || n || drand's randomness for the round of the join).
        let mut pre = Bytes::from_slice(&t.k.env, b"dohyo-quick");
        pre.append(&t.id.clone().to_xdr(&t.k.env));
        pre.append(&a.clone().to_xdr(&t.k.env));
        pre.extend_from_array(&[0, 0, 0, 1]);
        pre.extend_from_array(&t.d.draws[i].randomness);
        assert_eq!(r.number, t.k.env.crypto().sha256(&pre).to_bytes());
        // Worked out again here, from the fixture and the number alone.
        let n = r.number.to_array();
        let piece = u64::from_be_bytes(n[..8].try_into().unwrap()) % 240;
        assert_eq!(r.start_ts, t.d.end - (piece + 1) * 300);
        assert_eq!(r.rise, n[31] % 2 == 1);
        let ends = [coins.0, coins.1].map(|c| (t.price(r.start_ts, c), t.price(r.start_ts + 300, c)));
        assert_eq!([(r.a_start, r.a_end), (r.b_start, r.b_end)], ends);
        let went = ends.map(|(s, e)| (e - s) * 1_000_000_000 / s * if r.rise { 1 } else { -1 });
        assert_eq!([r.a_score, r.b_score], went);
        let first = went[0] > went[1];
        assert_eq!((r.status, &r.winner), (Status::Won, &Some(if first { a.clone() } else { b.clone() })));
        assert_eq!(t.money(&a, &b), if first { (12 * XLM, 8 * XLM, 0) } else { (8 * XLM, 12 * XLM, 0) });
        rises += r.rise as u32;
        firsts += first as u32;
        assert_eq!(t.c.try_finish(&a, &1, &None), Err(Ok(Error::AlreadyOver)));
        assert_eq!(t.c.try_take_back(&a), Err(Ok(Error::NotOpen)));
    }
    // These eight real numbers drew both directions, and both sides won.
    assert!((1..8).contains(&rises) && (1..8).contains(&firsts), "{rises} rises, {firsts} first players");
}

#[test]
fn in_each_of_the_240_pieces_a_pair_wins_once_with_the_rise_and_once_with_the_fall() {
    let t = setup();
    let env = &t.k.env;
    let mut even = 0;
    for x in 0..4 {
        for y in 0..4 {
            if x == y {
                continue;
            }
            let (a, b) = t.matched(0, (x, y), 1);
            let bout = t.c.get(&a, &1);
            let mut wins = [0, 0];
            for piece in 0..PIECES {
                let end = |rise: bool| {
                    env.as_contract(&t.id, || {
                        let mut m = bout.clone();
                        (super::fight(env, &mut m, piece, rise), m.winner, m.a_score, m.b_score)
                    })
                };
                let (up, down) = (end(true), end(false));
                assert_eq!((up.2, up.3), (-down.2, -down.3));
                match (up.0, down.0) {
                    (Status::Won, Status::Won) => {
                        let mut both = [up.1.unwrap(), down.1.unwrap()];
                        wins[(both[0] == b) as usize] += 1;
                        wins[(both[1] == b) as usize] += 1;
                        if both[0] == b {
                            both.reverse();
                        }
                        assert_eq!(both, [a.clone(), b.clone()], "piece {piece}: the same player won both ways");
                    }
                    (Status::Even, Status::Even) => even += 1,
                    other => panic!("piece {piece}: {other:?}"),
                }
            }
            assert_eq!(wins[0], wins[1]);
        }
    }
    assert!(even <= 2, "{even} even pieces of 2,880");
}

#[test]
fn the_piece_and_the_direction_come_from_different_bits_of_the_number() {
    let env = Env::default();
    let of = |n: [u8; 32]| drawn(&BytesN::from_array(&env, &n));
    // The last byte alone turns the direction and never the piece.
    let mut n = [7u8; 32];
    for last in 0..=255u8 {
        n[31] = last;
        assert_eq!(of(n), (of([7; 32]).0, last & 1 == 1));
    }
    // Every piece is reached with both directions, and each by as many numbers as any other, except that the first
    // 16 have one more of 7.6 * 10^16.
    let mut seen = [[0u32; 2]; PIECES as usize];
    for v in 0..PIECES * 4 {
        for last in [0u8, 1] {
            let mut n = [0u8; 32];
            n[..8].copy_from_slice(&v.to_be_bytes());
            n[31] = last;
            let (piece, rise) = of(n);
            seen[piece as usize][rise as usize] += 1;
        }
    }
    assert!(seen.iter().all(|s| *s == [4, 4]));
    assert_eq!((u64::MAX % PIECES + 1, u64::MAX / PIECES), (16, 76_861_433_640_456_465));
}

#[test]
fn the_round_is_fixed_at_the_join_from_the_ledgers_time_and_nobody_can_know_it_yet() {
    let t = setup();
    let mut waits = std::collections::BTreeSet::new();
    for s in 0..7 {
        let now = t.d.draws[0].at + s;
        t.k.at(now);
        let (a, b) = (t.k.player(5), t.k.player(5));
        t.c.open(&a, &t.coin(0), &XLM);
        assert_eq!(t.c.get(&a, &1).draw_round, 0);
        t.c.join(&a, &1, &b, &t.coin(1));
        let m = t.c.get(&a, &1);
        assert_eq!((m.joined_at, m.day_end), (now, t.d.end));
        let wait = DRAND_GENESIS + (m.draw_round - 1) * DRAND_PERIOD - now;
        waits.insert(wait);
        // At the edge: if the ledger's time were 9 seconds behind the real time, the newest round out would still be an
        // earlier one, wherever in drand's three seconds the join falls.
        assert!(drand_round_at(now + 9) < m.draw_round);
        // At 10 it would be out in one case of three, and from 12 on always. That is the margin, no more and no less.
        assert_eq!(drand_round_at(now + 10) >= m.draw_round, wait == 10);
        assert!(drand_round_at(now + 12) >= m.draw_round);
    }
    assert_eq!(waits.into_iter().collect::<StdVec<_>>(), [10, 11, 12]);
}

#[test]
fn two_bouts_on_the_same_round_are_drawn_differently() {
    let t = setup();
    // The same second, the same coins, the same drand round: twenty bouts of twenty players, and one player's next one.
    let mut names: StdVec<(Address, u32)> = (0..20).map(|_| (t.matched(0, (0, 1), 1).0, 1)).collect();
    let a = names[0].0.clone();
    t.c.open(&a, &t.coin(0), &XLM);
    t.c.join(&a, &2, &t.k.player(1), &t.coin(1));
    names.push((a, 2));
    t.k.at(t.d.draws[0].at + 12);
    let over: StdVec<Bout> = names.iter().map(|(a, n)| t.c.finish(a, n, &t.sig(0))).collect();
    assert!(over.iter().all(|b| b.draw_round == t.d.draws[0].round));
    let numbers: std::collections::BTreeSet<[u8; 32]> = over.iter().map(|b| b.number.to_array()).collect();
    assert_eq!(numbers.len(), 21);
    // The minutes differ, and both directions come up.
    let minutes: std::collections::BTreeSet<u64> = over.iter().map(|b| b.start_ts).collect();
    let rises = over.iter().filter(|b| b.rise).count();
    assert!(minutes.len() >= 15 && (3..=18).contains(&rises), "{} different minutes, {rises} rises", minutes.len());
    // The same names on another contract with the same code get other numbers too.
    let twin = t.k.env.register(QuickContract, (t.k.xlm.clone(), t.k.crypto.clone(), t.beacon.address.clone(), t.c.coins()));
    let elsewhere = t.k.env.as_contract(&twin, || number_of(&t.k.env, &over[0], &BytesN::from_array(&t.k.env, &t.d.draws[0].randomness)));
    assert_ne!(elsewhere, over[0].number);
}

#[test]
fn without_the_number_nobody_finishes_and_another_round_is_refused() {
    let t = setup();
    let (a, b) = t.matched(0, (0, 1), 1);
    t.k.at(t.d.draws[0].at + 20);
    assert_eq!(t.c.try_finish(&a, &1, &None), Err(Ok(Error::NumberPending)));
    assert_eq!(t.c.try_finish(&a, &1, &t.sig(1)), Err(Ok(Error::NumberPending)));
    assert_eq!(t.c.try_finish(&a, &1, &Some(BytesN::from_array(&t.k.env, &[9; 96]))), Err(Ok(Error::NumberPending)));
    assert_eq!(t.money(&a, &b), (9 * XLM, 9 * XLM, 2 * XLM));
    assert_eq!(t.c.finish(&a, &1, &t.sig(0)).status, Status::Won);
}

/// Who loses bout 0 of `coins`, from a first run in a world of its own.
fn loser_is_first(coins: (usize, usize)) -> bool {
    let t = setup();
    let (a, _) = t.matched(0, coins, 1);
    t.k.at(t.d.draws[0].at + 12);
    t.c.finish(&a, &1, &t.sig(0)).winner != Some(a)
}

#[test]
fn a_loser_who_waits_for_the_hour_gets_nothing_back_if_the_number_is_there() {
    let first_loses = loser_is_first((0, 1));
    let t = setup();
    let (a, b) = t.matched(0, (0, 1), 1);
    // Somebody has brought the round to the beacon, but nobody has finished the bout.
    t.k.at(t.d.draws[0].at + 30);
    t.beacon.submit(&t.d.draws[0].round, &BytesN::from_array(&t.k.env, &t.d.draws[0].sig));
    t.k.at(t.d.draws[0].at + NUMBER_LATE);
    // The loser is the first to call, without a signature, and says nothing about the number.
    let r = t.c.finish(&a, &1, &None);
    assert_eq!(r.status, Status::Won);
    assert_eq!(r.winner, Some(if first_loses { b.clone() } else { a.clone() }));
    assert_eq!(t.money(&a, &b), if first_loses { (9 * XLM, 11 * XLM, 0) } else { (11 * XLM, 9 * XLM, 0) });
}

#[test]
fn a_later_round_on_the_beacon_proves_that_drand_ran_so_the_stakes_stay_until_the_number_is_brought() {
    let t = setup();
    let (a, _) = t.matched(0, (0, 1), 1);
    let later = &t.d.draws[7];
    t.k.at(later.at + 30);
    t.beacon.submit(&later.round, &BytesN::from_array(&t.k.env, &later.sig));
    t.k.at(t.d.draws[0].at + NUMBER_LATE + 60);
    assert_eq!(t.c.try_finish(&a, &1, &None), Err(Ok(Error::NumberPending)));
    assert_eq!(t.c.try_finish(&a, &1, &t.sig(1)), Err(Ok(Error::NumberPending)));
    assert_eq!(t.k.balance(&t.id), 2 * XLM);
    assert_eq!(t.c.finish(&a, &1, &t.sig(0)).status, Status::Won);
    assert_eq!(t.k.balance(&t.id), 0);
}

#[test]
fn if_drand_stops_both_get_their_stake_back_after_an_hour() {
    let t = setup();
    // An older round is on the beacon: that proves nothing about ours.
    let old = &t.d.draws[0];
    t.beacon.submit(&old.round, &BytesN::from_array(&t.k.env, &old.sig));
    let (a, b) = t.matched(3, (2, 3), 3);
    t.k.at(t.d.draws[3].at + NUMBER_LATE - 1);
    assert_eq!(t.c.try_finish(&a, &1, &None), Err(Ok(Error::NumberPending)));
    t.k.at(t.d.draws[3].at + NUMBER_LATE);
    let r = t.c.finish(&a, &1, &None);
    assert_eq!((r.status, r.winner, r.start_ts), (Status::NoNumber, None, 0));
    assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    assert_eq!(t.c.try_finish(&a, &1, &t.sig(3)), Err(Ok(Error::AlreadyOver)));
}

#[test]
fn a_bout_nobody_finished_for_a_day_goes_back_to_both() {
    let t = setup();
    let (a, b) = t.matched(0, (0, 2), 4);
    t.k.at(t.d.draws[0].at + TOO_LATE);
    let r = t.c.finish(&a, &1, &t.sig(0));
    assert_eq!((r.status, r.winner), (Status::TooLate, None));
    assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
}

/// A bout of BTC and ETH joined at the moment of draw `i` whose number draws this piece.
fn drawing(t: &T, i: usize, piece: u64) -> (Address, Address) {
    let env = &t.k.env;
    loop {
        let a = t.k.player(10);
        let mut pre = Bytes::from_slice(env, b"dohyo-quick");
        pre.append(&t.id.clone().to_xdr(env));
        pre.append(&a.clone().to_xdr(env));
        pre.extend_from_array(&[0, 0, 0, 1]);
        pre.extend_from_array(&t.d.draws[i].randomness);
        if drawn(&env.crypto().sha256(&pre).to_bytes()).0 == piece {
            let b = t.k.player(10);
            t.c.open(&a, &t.coin(0), &XLM);
            t.c.join(&a, &1, &b, &t.coin(1));
            return (a, b);
        }
    }
}

#[test]
fn a_loser_who_is_quicker_than_the_oracle_gets_nothing_back() {
    // The bell that ends the newest piece isn't on the oracle yet, more than five minutes after it.
    let mut d = day();
    let last = d.prices.pop().unwrap();
    let t = setup_with(d, None);
    let (a, b) = drawing(&t, 0, 0);
    let before = t.c.get(&a, &1);
    assert_eq!(before.day_end, t.d.end);
    for after in [12, 600, STALE_GRACE - 1] {
        t.k.at(t.d.draws[0].at + after);
        assert_eq!(t.c.try_finish(&a, &1, &t.sig(0)), Err(Ok(Error::PricePending)));
    }
    // Nothing has changed, and the round isn't on the beacon either.
    assert_eq!((t.c.get(&a, &1), t.money(&a, &b)), (before, (9 * XLM, 9 * XLM, 2 * XLM)));
    assert_eq!(t.beacon.latest(), 0);
    // The price comes, even in the last second of that hour, and the bout is won.
    t.k.push_at(&t.k.crypto, t.d.end, &last.map(Some));
    let r = t.c.finish(&a, &1, &t.sig(0));
    assert_eq!((r.status, r.a_end, r.b_end), (Status::Won, last[0], last[1]));
    let a_wins = r.winner == Some(a.clone());
    assert_eq!(t.money(&a, &b), if a_wins { (11 * XLM, 9 * XLM, 0) } else { (9 * XLM, 11 * XLM, 0) });
}

#[test]
fn with_the_number_on_the_beacon_a_price_in_the_last_second_still_pays_the_winner_when_a_loser_calls_first() {
    let play = |number_on_the_beacon: bool| {
        let mut d = day();
        let last = d.prices.pop().unwrap();
        let t = setup_with(d, None);
        let (a, b) = drawing(&t, 0, 0);
        let draw = &t.d.draws[0];
        t.k.at(draw.at + 12);
        assert_eq!(t.c.try_finish(&a, &1, &t.sig(0)), Err(Ok(Error::PricePending)));
        if number_on_the_beacon {
            // What our keeper does then: the finish that failed has left no number behind.
            t.beacon.submit(&draw.round, &BytesN::from_array(&t.k.env, &draw.sig));
        }
        t.k.at(draw.at + STALE_GRACE - 1);
        assert_eq!(t.c.try_finish(&a, &1, &t.sig(0)), Err(Ok(Error::PricePending)));
        t.k.push_at(&t.k.crypto, t.d.end, &last.map(Some));
        // The loser calls first, and keeps quiet about the number.
        t.k.at(draw.at + STALE_GRACE);
        let r = t.c.finish(&a, &1, &None);
        let won = r.winner == Some(a.clone());
        (r.status, t.money(&a, &b), won)
    };
    let (status, money, a_won) = play(true);
    assert_eq!((status, money), (Status::Won, if a_won { (11 * XLM, 9 * XLM, 0) } else { (9 * XLM, 11 * XLM, 0) }));
    // Without it the contract can't tell this from a drand that stopped.
    assert_eq!(play(false), (Status::NoNumber, (10 * XLM, 10 * XLM, 0), false));
}

/// Reflector goes on for `wait` seconds after a join, bell by bell. How does the oldest piece end that long after it?
fn oldest_piece_after(wait: u64) -> Status {
    let t = setup();
    let (draw, last) = (&t.d.draws[7], t.d.prices[PIECES as usize].map(Some));
    // Ledgers go on with the time, as Reflector's entries live by them.
    let go = |ts: u64| {
        t.k.env.ledger().with_mut(|l| {
            l.sequence_number += (ts.saturating_sub(l.timestamp) / 5) as u32;
            l.timestamp = ts;
        })
    };
    t.k.push_at(&t.k.crypto, t.d.end + RESOLUTION, &last);
    go(draw.at);
    let (a, _) = drawing(&t, 7, PIECES - 1);
    assert_eq!(t.c.get(&a, &1).day_end, t.d.end);
    let mut bell = t.d.end + 2 * RESOLUTION;
    while bell + 5 <= draw.at + wait {
        go(bell + 5);
        t.k.push_at(&t.k.crypto, bell, &last);
        bell += RESOLUTION;
    }
    go(draw.at + wait);
    t.c.finish(&a, &1, &t.sig(7)).status
}

#[test]
fn the_oldest_piece_can_be_read_for_seventy_minutes_and_is_gone_after_seventy_six() {
    assert_eq!(oldest_piece_after(70 * 60 - 1), Status::Won);
    assert_eq!(oldest_piece_after(76 * 60), Status::NoPrice);
}

#[test]
fn a_price_that_never_comes_pays_both_back_after_an_hour_whoever_calls() {
    let drawn = {
        let t = setup();
        let (a, _) = t.matched(1, (0, 1), 1);
        t.k.at(t.d.draws[1].at + 12);
        t.c.finish(&a, &1, &t.sig(1)).start_ts
    };
    // The same bout again, but Reflector missed one of the four prices.
    for hole in [(drawn, 0), (drawn + 300, 0), (drawn, 1), (drawn + 300, 1)] {
        let t = setup_with(day(), Some(hole));
        let (a, b) = t.matched(1, (0, 1), 1);
        t.k.at(t.d.draws[1].at + 12);
        assert_eq!(t.c.try_finish(&a, &1, &t.sig(1)), Err(Ok(Error::PricePending)));
        t.k.at(t.d.draws[1].at + STALE_GRACE - 1);
        assert_eq!(t.c.try_finish(&a, &1, &t.sig(1)), Err(Ok(Error::PricePending)));
        assert_eq!(t.money(&a, &b), (9 * XLM, 9 * XLM, 2 * XLM));
        t.k.at(t.d.draws[1].at + STALE_GRACE);
        let r = t.c.finish(&a, &1, &t.sig(1));
        assert_eq!((r.status, r.winner, r.start_ts), (Status::NoPrice, None, drawn));
        assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    }
    // One missing for a third coin changes nothing.
    let t = setup_with(day(), Some((drawn, 2)));
    let (a, _) = t.matched(1, (0, 1), 1);
    t.k.at(t.d.draws[1].at + 12);
    assert_eq!(t.c.finish(&a, &1, &t.sig(1)).status, Status::Won);
}

#[test]
fn an_even_bout_pays_both_back() {
    // ETH costs a tenth of BTC in this day, always, so both move exactly alike.
    let mut d = day();
    d.prices.iter_mut().for_each(|p| {
        p[0] -= p[0] % 10;
        p[1] = p[0] / 10;
    });
    let t = setup_with(d, None);
    let (a, b) = t.matched(0, (0, 1), 5);
    t.k.at(t.d.draws[0].at + 12);
    let r = t.c.finish(&a, &1, &t.sig(0));
    assert_eq!((r.status, r.winner, r.a_score == r.b_score), (Status::Even, None, true));
    assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
}

#[test]
fn opening_needs_a_known_coin_the_smallest_stake_and_no_other_open_bout() {
    let t = setup();
    let a = t.k.player(10);
    assert_eq!(t.c.try_open(&a, &t.coin(0), &(MIN_STAKE - 1)), Err(Ok(Error::StakeTooSmall)));
    assert_eq!(t.c.try_open(&a, &t.coin(0), &-XLM), Err(Ok(Error::StakeTooSmall)));
    assert_eq!(t.c.try_open(&a, &symbol_short!("NOPE"), &XLM), Err(Ok(Error::UnknownCoin)));
    assert!(t.c.try_open(&a, &t.coin(0), &(11 * XLM)).is_err()); // more than the player has
    assert_eq!((t.c.opened(&a), t.k.balance(&a)), (0, 10 * XLM));
    assert_eq!(t.c.open(&a, &t.coin(0), &MIN_STAKE), 1);
    assert_eq!(t.c.try_open(&a, &t.coin(1), &XLM), Err(Ok(Error::AlreadyOpen)));
    // Once somebody has joined, or it was taken back, the player may open the next one.
    t.c.join(&a, &1, &t.k.player(1), &t.coin(1));
    assert_eq!(t.c.open(&a, &t.coin(1), &XLM), 2);
    t.c.take_back(&a);
    assert_eq!((t.c.open(&a, &t.coin(1), &XLM), t.c.opened(&a)), (3, 3));
    assert_eq!(t.c.bouts_of(&a, &0, &9).iter().map(|b| b.status).collect::<StdVec<_>>(), [Status::Open, Status::TakenBack, Status::Matched]);
}

#[test]
fn joining_needs_another_player_and_another_coin_of_the_list() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    t.c.open(&a, &t.coin(0), &(2 * XLM));
    assert_eq!(t.c.try_join(&a, &2, &b, &t.coin(1)), Err(Ok(Error::NotFound)));
    assert_eq!(t.c.try_join(&b, &1, &a, &t.coin(1)), Err(Ok(Error::NotFound)));
    assert_eq!(t.c.try_join(&a, &1, &a, &t.coin(1)), Err(Ok(Error::CannotFightYourself)));
    assert_eq!(t.c.try_join(&a, &1, &b, &t.coin(0)), Err(Ok(Error::SameCoin)));
    assert_eq!(t.c.try_join(&a, &1, &b, &symbol_short!("NOPE")), Err(Ok(Error::UnknownCoin)));
    assert_eq!(t.c.try_finish(&a, &1, &t.sig(0)), Err(Ok(Error::NotMatched)));
    assert!(t.c.try_join(&a, &1, &t.k.player(1), &t.coin(1)).is_err()); // has 1 XLM, 2 are needed
    assert_eq!((t.k.balance(&t.id), t.c.get(&a, &1).status), (2 * XLM, Status::Open));
    t.c.join(&a, &1, &b, &t.coin(1));
    assert_eq!(t.c.try_join(&a, &1, &t.k.player(5), &t.coin(2)), Err(Ok(Error::NotOpen)));
}

#[test]
fn only_its_owner_takes_an_open_bout_back_even_after_its_storage_has_run_out() {
    let t = setup();
    let env = &t.k.env;
    let a = t.k.player(10);
    // Without the owner's signature nothing moves.
    t.c.open(&a, &t.coin(0), &(7 * XLM));
    env.set_auths(&[]);
    assert!(t.c.try_take_back(&a).is_err());
    assert_eq!(t.k.balance(&t.id), 7 * XLM);
    env.mock_all_auths();
    // Two months and nobody came. The entries are archived by then, and the same call brings them back.
    let ttl = env.as_contract(&t.id, || env.storage().persistent().get_ttl(&Key::Bout(a.clone(), 1)));
    assert_eq!(ttl, KEEP);
    env.ledger().with_mut(|l| {
        l.sequence_number += 2 * KEEP;
        l.timestamp += 60 * 86_400;
    });
    t.c.take_back(&a);
    // It asked for exactly one signature, the owner's.
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, a);
    assert_eq!((t.k.balance(&a), t.k.balance(&t.id)), (10 * XLM, 0));
    assert_eq!(t.c.get(&a, &1).status, Status::TakenBack);
    assert_eq!(t.c.try_take_back(&a), Err(Ok(Error::NotOpen)));
    assert_eq!(t.c.try_take_back(&t.k.player(1)), Err(Ok(Error::NotFound)));
}

#[test]
fn a_player_who_cannot_receive_never_holds_up_the_others_money() {
    // An asset whose issuer can lock a balance stands in for an account that was closed.
    let d = day();
    let mut k = Kit::new();
    let sac = k.env.register_stellar_asset_contract_v2(Address::generate(&k.env));
    sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    k.xlm = sac.address();
    let t = setup_in(k, d, None);
    let lock = StellarAssetClient::new(&t.k.env, &t.k.xlm);
    let (a, b) = t.matched(0, (0, 1), 2);
    lock.set_authorized(&a, &false);
    t.k.at(t.d.draws[0].at + NUMBER_LATE);
    let r = t.c.finish(&a, &1, &None);
    assert_eq!((r.status, &r.owed), (Status::NoNumber, &vec![&t.k.env, a.clone()]));
    assert_eq!(t.money(&a, &b), (8 * XLM, 10 * XLM, 2 * XLM));
    // Trying again pays nobody twice, and nothing is lost: once the account can receive, its own stake goes there.
    assert_eq!(t.c.finish(&a, &1, &t.sig(0)).owed.len(), 1);
    assert_eq!(t.money(&a, &b), (8 * XLM, 10 * XLM, 2 * XLM));
    lock.set_authorized(&a, &true);
    assert_eq!(t.c.finish(&a, &1, &None).owed.len(), 0);
    assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    assert_eq!(t.c.try_finish(&a, &1, &None), Err(Ok(Error::AlreadyOver)));
    // A winner who can't receive doesn't lose to the other one either: the bout waits, and after a day both stakes go back.
    let (a, b) = t.matched(0, (0, 1), 2);
    lock.set_authorized(&a, &false);
    lock.set_authorized(&b, &false);
    t.k.at(t.d.draws[0].at + 12);
    assert!(t.c.try_finish(&a, &1, &t.sig(0)).is_err());
    assert_eq!(t.c.get(&a, &1).status, Status::Matched);
    lock.set_authorized(&b, &true);
    t.k.at(t.d.draws[0].at + TOO_LATE);
    assert_eq!(t.c.finish(&a, &1, &None).owed, vec![&t.k.env, a.clone()]);
    assert_eq!(t.money(&a, &b), (8 * XLM, 10 * XLM, 2 * XLM));
}

#[test]
fn finishing_needs_no_signature_of_anybody_and_two_bouts_never_touch_each_others_money() {
    let t = setup();
    let (a, b) = t.matched(0, (0, 1), 1);
    let (c, d) = t.matched(0, (0, 1), 6);
    let waiting = t.k.player(10);
    t.c.open(&waiting, &t.coin(2), &(5 * XLM));
    t.k.at(t.d.draws[0].at + 12);
    t.k.env.set_auths(&[]);
    let first = t.c.finish(&a, &1, &t.sig(0));
    assert!(t.k.env.auths().is_empty());
    assert_eq!(t.k.balance(&t.id), (12 + 5) * XLM);
    // The same drand round, but each bout has a number of its own.
    let second = t.c.finish(&c, &1, &None);
    assert_ne!(first.number, second.number);
    assert_eq!(t.k.balance(&t.id), 5 * XLM);
    assert_eq!(t.k.balance(&a) + t.k.balance(&b), 20 * XLM);
    assert_eq!(t.k.balance(&c) + t.k.balance(&d), 20 * XLM);
}

#[test]
fn a_players_bouts_go_from_the_newest_down() {
    let t = setup();
    let a = t.k.player(10);
    for _ in 0..30 {
        t.c.open(&a, &t.coin(0), &MIN_STAKE);
        t.c.take_back(&a);
    }
    let ns = |before, limit| t.c.bouts_of(&a, &before, &limit).iter().map(|b| b.n).collect::<StdVec<u32>>();
    assert_eq!(ns(0, 100), (6..=30).rev().collect::<StdVec<u32>>());
    assert_eq!(ns(6, 100), [5, 4, 3, 2, 1]);
    assert_eq!(ns(31, 2), [30, 29]);
    assert!(ns(1, 5).is_empty());
    assert!(t.c.bouts_of(&t.k.player(1), &0, &25).is_empty());
}

/// Every entry a call created or changed, by its key.
fn written(env: &Env, call: impl FnOnce()) -> StdVec<std::string::String> {
    let entries = |env: &Env| -> std::collections::BTreeMap<std::string::String, std::string::String> {
        let s = env.to_ledger_snapshot();
        s.ledger_entries.iter().map(|(k, (e, _))| (std::format!("{k:?}"), std::format!("{e:?}"))).collect()
    };
    let before = entries(env);
    call();
    // A signature's one-time mark is random and its own, so it can't get in anybody's way.
    entries(env).into_iter().filter(|(k, e)| before.get(k) != Some(e) && !k.contains("LedgerKeyNonce")).map(|(k, _)| k).collect()
}

#[test]
fn five_openers_and_five_joiners_prepared_at_the_same_moment_write_what_they_said_beforehand() {
    // On the network a call names what it writes before it is in a ledger, and fails if it writes anything else there.
    // So: what each of the five writes when it is alone, and what it writes when all the others came first.
    let players = |t: &T| -> StdVec<(Address, Address)> { (0..5).map(|_| (t.k.player(10), t.k.player(10))).collect() };
    let open = |t: &T, p: &(Address, Address), i: usize| written(&t.k.env, || assert_eq!(t.c.open(&p.0, &t.coin(i % 4), &XLM), 1));
    let join = |t: &T, p: &(Address, Address), i: usize| written(&t.k.env, || t.c.join(&p.0, &1, &p.1, &t.coin((i + 1) % 4)));
    let together = setup();
    let pairs = players(&together);
    let opened: StdVec<_> = pairs.iter().enumerate().map(|(i, p)| open(&together, p, i)).collect();
    let joined: StdVec<_> = pairs.iter().enumerate().map(|(i, p)| join(&together, p, i)).collect();
    for i in 0..5 {
        let alone = setup();
        let same = players(&alone);
        assert_eq!(same, pairs);
        assert_eq!(open(&alone, &same[i], i), opened[i]);
        assert_eq!(join(&alone, &same[i], i), joined[i]);
        // The bout, the player's count, both balances. And at the join: the bout and both balances.
        assert_eq!((opened[i].len(), joined[i].len()), (4, 3), "{:#?}", (&opened[i], &joined[i]));
    }
}

#[test]
fn every_step_leaves_its_event() {
    let t = setup();
    let env = &t.k.env;
    let (a, b) = (t.k.player(10), t.k.player(10));
    let last = |want: soroban_sdk::xdr::ContractEvent| {
        let all = env.events().all().filter_by_contract(&t.id);
        assert_eq!(all.events().last(), Some(&want));
    };
    t.c.open(&a, &t.coin(0), &XLM);
    last(Opened { opener: a.clone(), n: 1, coin: t.coin(0), stake: XLM }.to_xdr(env, &t.id));
    t.c.join(&a, &1, &b, &t.coin(1));
    let m = t.d.draws[0].round;
    last(Joined { opener: a.clone(), n: 1, player: b, coin: t.coin(1), draw_round: m, day_end: t.d.end }.to_xdr(env, &t.id));
    t.k.at(t.d.draws[0].at + 12);
    let r = t.c.finish(&a, &1, &t.sig(0));
    let over = Over {
        opener: a.clone(),
        n: 1,
        status: Status::Won,
        winner: r.winner,
        start_ts: r.start_ts,
        rise: r.rise,
        a_score: r.a_score,
        b_score: r.b_score,
    };
    last(over.to_xdr(env, &t.id));
    t.c.open(&a, &t.coin(0), &XLM);
    t.c.take_back(&a);
    last(TakenBack { opener: a, n: 2 }.to_xdr(env, &t.id));
}

#[test]
fn what_the_contract_was_made_with_is_shown() {
    let t = setup();
    assert_eq!((t.c.token(), t.c.feed(), t.c.beacon()), (t.k.xlm.clone(), t.k.crypto.clone(), t.beacon.address.clone()));
    assert_eq!(t.c.coins(), soroban_sdk::Vec::from_array(&t.k.env, CRYPTO.map(|c| Symbol::new(&t.k.env, c))));
}
