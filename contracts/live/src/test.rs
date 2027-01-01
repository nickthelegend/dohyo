extern crate std;
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use rand::{rngs::StdRng, Rng, SeedableRng};
use soroban_sdk::{
    symbol_short,
    testutils::{storage::Persistent as _, Address as _, Events as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Env, Event,
};
use std::vec::Vec as StdVec;

const XLM: i128 = 10_000_000;
const COINS: [&str; 4] = ["BTC", "ETH", "XLM", "SOL"];
const NAMES: [&str; 3] = ["KRAKEN", "OKX", "GATE"];
/// A second that is 1 after an even one, so that rounding to ticks shows.
const NOW: u64 = 1_798_800_001;

/// What the exchanges show: `[exchange][coin]`, in units of a cent with 14 decimals.
type Shown = [[Option<i128>; 4]; 3];
const fn cents(c: i128) -> Option<i128> {
    Some(c * 1_000_000_000_000)
}
/// Three exchanges that don't agree on what a coin costs, as it really is.
const START: Shown = [
    [cents(5_000_000), cents(160_000), cents(1_000), cents(6_000)],
    [cents(5_002_000), cents(160_100), cents(1_001), cents(6_003)],
    [cents(4_999_000), cents(159_900), cents(999), cents(5_998)],
];
/// Every exchange's coin moved by so many thousandths of a percent.
fn after(moves: [i128; 4]) -> Shown {
    START.map(|e| {
        let mut out = e;
        for (c, p) in out.iter_mut().enumerate() {
            *p = p.map(|p| p + p * moves[c] / 100_000);
        }
        out
    })
}

struct T {
    env: Env,
    c: LiveContractClient<'static>,
    id: Address,
    xlm: Address,
    keys: [SigningKey; 3],
}

fn setup_on(env: Env, xlm: Address) -> T {
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(NOW);
    let keys = [1u8, 2, 3].map(|n| SigningKey::from_bytes(&[n; 32]));
    let coins = Vec::from_array(&env, COINS.map(|c| Symbol::new(&env, c)));
    let who = Vec::from_array(&env, core::array::from_fn::<_, 3, _>(|i| reporter(&env, NAMES[i], &keys[i])));
    let id = env.register(LiveContract, (xlm.clone(), coins, who));
    let c = LiveContractClient::new(&env, &id);
    T { env, c, id, xlm, keys }
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    let xlm = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    setup_on(env, xlm)
}

fn reporter(env: &Env, name: &str, key: &SigningKey) -> Reporter {
    Reporter { name: Symbol::new(env, name), key: BytesN::from_array(env, &key.verifying_key().to_bytes()) }
}

impl T {
    fn coin(&self, i: usize) -> Symbol {
        Symbol::new(&self.env, COINS[i])
    }
    fn player(&self, xlm: i128) -> Address {
        let a = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.xlm).mint(&a, &(xlm * XLM));
        a
    }
    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.xlm).balance(a)
    }
    fn money(&self, a: &Address, b: &Address) -> (i128, i128, i128) {
        (self.balance(a), self.balance(b), self.balance(&self.id))
    }
    fn at(&self, ts: u64) {
        self.env.ledger().set_timestamp(ts);
    }
    /// Signs as reporter `by` with `key`, for the contract `to`.
    fn signed(&self, key: &SigningKey, to: &Address, by: usize, at: u64, shown: &[Option<i128>; 4]) -> Report {
        let mut prices = Map::new(&self.env);
        for (c, p) in shown.iter().enumerate() {
            if let Some(p) = p {
                prices.set(self.coin(c), *p);
            }
        }
        let text = self.env.as_contract(to, || message(&self.env, at, &prices));
        let sig = key.sign(&text.iter().collect::<StdVec<u8>>()).to_bytes();
        Report { by: by as u32, prices, sig: BytesN::from_array(&self.env, &sig) }
    }
    /// The reports of these reporters.
    fn of(&self, who: &[usize], at: u64, shown: &Shown) -> Tick {
        let mut reports = Vec::new(&self.env);
        for &i in who {
            reports.push_back(self.signed(&self.keys[i], &self.id, i, at, &shown[i]));
        }
        Tick { at, reports }
    }
    fn tick(&self, at: u64, shown: &Shown) -> Tick {
        self.of(&[0, 1, 2], at, shown)
    }
    /// Two new players with 10 XLM each who have both picked. It is a's bout 1.
    fn matched(&self, coins: (usize, usize), stake: i128) -> (Address, Address, Bout) {
        let (a, b) = (self.player(10), self.player(10));
        assert_eq!(self.c.open(&a, &self.coin(coins.0), &(stake * XLM)), 1);
        self.c.join(&a, &1, &b, &self.coin(coins.1));
        let bout = self.c.get(&a, &1);
        (a, b, bout)
    }
}

/// The SDK signs, and this contract checks. Both have to build the same bytes (packages/sdk/test/unit/live.test.ts).
#[test]
fn a_reporter_signs_exactly_what_the_sdk_writes() {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/live-tick.json")).unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let env = Env::default();
    let network: BytesN<32> = env.crypto().sha256(&Bytes::from_slice(&env, b"Test SDF Network ; September 2015")).into();
    env.ledger().set_network_id(network.to_array());
    let who = Vec::from_array(&env, core::array::from_fn::<_, 3, _>(|i| reporter(&env, NAMES[i], &SigningKey::from_bytes(&[i as u8 + 1; 32]))));
    let id = env.register_at(&Address::from_str(&env, v["contract"].as_str().unwrap()), LiveContract, (Address::generate(&env), Vec::<Symbol>::new(&env), who));
    let hex = |b: Bytes| b.iter().map(|x| std::format!("{x:02x}")).collect::<std::string::String>();
    let mut prices = Map::new(&env);
    let signs = |p: &Map<Symbol, i128>| hex(env.as_contract(&id, || message(&env, v["at"].as_u64().unwrap(), p)));
    assert_eq!(signs(&prices), v["empty"].as_str().unwrap());
    for (coin, p) in v["prices"].as_object().unwrap() {
        prices.set(Symbol::new(&env, coin), p.as_str().unwrap().parse::<i128>().unwrap());
    }
    assert_eq!(signs(&prices), v["message"].as_str().unwrap());
}

#[test]
fn the_coin_that_did_better_wins_both_stakes_in_the_same_call() {
    // Up against up, up against down, down against down: the better one wins, whoever picked it.
    for (moves, first) in [([30, 10, 0, 0], true), ([10, 30, 0, 0], false), ([5, -5, 0, 0], true), ([-20, -10, 0, 0], false)] {
        let t = setup();
        let (a, b, m) = t.matched((0, 1), 2);
        assert_eq!(t.money(&a, &b), (8 * XLM, 8 * XLM, 4 * XLM));
        assert_eq!((m.status, m.seen.len(), m.winner.clone()), (Status::Matched, 0, None));
        t.at(m.end_ts);
        let r = t.c.finish(&a, &1, &t.tick(m.start_ts, &START), &t.tick(m.end_ts, &after(moves)));
        assert_eq!(r, t.c.get(&a, &1));
        assert_eq!((r.status, r.winner), (Status::Won, Some(if first { a.clone() } else { b.clone() })));
        assert_eq!((r.a_score, r.b_score), (moves[0] * 10_000, moves[1] * 10_000));
        assert_eq!(t.money(&a, &b), if first { (12 * XLM, 8 * XLM, 0) } else { (8 * XLM, 12 * XLM, 0) });
        // What decided stays in the bout, exchange by exchange.
        assert_eq!(r.seen.iter().map(|s| s.name).collect::<StdVec<_>>(), NAMES.map(|n| Symbol::new(&t.env, n)));
        for (i, s) in r.seen.iter().enumerate() {
            let end = after(moves)[i];
            assert_eq!([Some(s.a_start), Some(s.a_end), Some(s.b_start), Some(s.b_end)], [START[i][0], end[0], START[i][1], end[1]]);
        }
        assert_eq!(t.c.try_finish(&a, &1, &t.tick(m.start_ts, &START), &t.tick(m.end_ts, &START)), Err(Ok(Error::AlreadyOver)));
        assert_eq!(t.c.try_call_off(&a, &1), Err(Ok(Error::AlreadyOver)));
    }
}

#[test]
fn the_race_starts_ten_to_twelve_seconds_after_both_picks_are_written_down() {
    let t = setup();
    for s in 0..4 {
        let now = NOW + s;
        t.at(now);
        let (a, b) = (t.player(5), t.player(5));
        t.c.open(&a, &t.coin(0), &XLM);
        assert_eq!((t.c.get(&a, &1).start_ts, t.c.get(&a, &1).end_ts), (0, 0));
        t.c.join(&a, &1, &b, &t.coin(1));
        let m = t.c.get(&a, &1);
        assert_eq!((m.joined_at, m.start_ts % TICK, m.end_ts - m.start_ts), (now, 0, LENGTH));
        // At the edge: if the ledger's time were 10 seconds behind the real time, the opening price still wouldn't be there.
        assert!(m.start_ts > now + LEAD && m.start_ts <= now + LEAD + TICK);
    }
}

#[test]
fn nobody_picks_or_changes_a_pick_once_the_race_is_fixed() {
    let t = setup();
    let (a, b, m) = t.matched((0, 1), 1);
    for at in [m.joined_at, m.start_ts, m.start_ts + 30, m.end_ts] {
        t.at(at);
        assert_eq!(t.c.try_join(&a, &1, &t.player(5), &t.coin(2)), Err(Ok(Error::NotOpen)));
        assert_eq!(t.c.try_join(&a, &1, &b, &t.coin(3)), Err(Ok(Error::NotOpen)));
        assert_eq!(t.c.try_take_back(&a), Err(Ok(Error::NotOpen)));
    }
    let now = t.c.get(&a, &1);
    assert_eq!((now.a_coin, now.b_coin, now.start_ts), (t.coin(0), Some(t.coin(1)), m.start_ts));
}

#[test]
fn prices_of_any_other_second_are_refused() {
    let t = setup();
    let (a, _, m) = t.matched((0, 1), 1);
    t.at(m.end_ts + 20);
    let (s, e) = (m.start_ts, m.end_ts);
    let end = after([9, 1, 0, 0]);
    // Older, newer, turned round, and a tick that says the right second over reports for another one.
    for (x, y) in [(s - TICK, e), (s + TICK, e), (s, e - TICK), (s, e + TICK), (e, s), (e, e), (s, s)] {
        assert_eq!(t.c.try_finish(&a, &1, &t.tick(x, &START), &t.tick(y, &end)), Err(Ok(Error::WrongTime)), "{x} {y}");
    }
    let mut old = t.tick(s - TICK, &START);
    old.at = s;
    assert!(t.c.try_finish(&a, &1, &old, &t.tick(e, &end)).is_err());
    assert_eq!(t.c.get(&a, &1), m);
    assert_eq!(t.c.finish(&a, &1, &t.tick(s, &START), &t.tick(e, &end)).status, Status::Won);
}

#[test]
fn a_price_that_its_reporter_did_not_sign_for_this_contract_is_refused() {
    let t = setup();
    let (a, b, m) = t.matched((0, 1), 1);
    t.at(m.end_ts + ALL_THREE);
    let first = t.tick(m.start_ts, &START);
    let end = after([1, 9, 0, 0]);
    let good = t.tick(m.end_ts, &end);
    let with = |i: u32, r: Report| {
        let mut x = good.clone();
        x.reports.set(i, r);
        t.c.try_finish(&a, &1, &first, &x).is_err()
    };
    // Changed after signing: one price, one more price, one less.
    let mut r = good.reports.get(0).unwrap();
    r.prices.set(t.coin(0), START[0][0].unwrap() * 2);
    assert!(with(0, r));
    let mut r = good.reports.get(1).unwrap();
    r.prices.set(symbol_short!("DOGE"), 1);
    assert!(with(1, r));
    let mut r = good.reports.get(2).unwrap();
    r.prices.remove(t.coin(3));
    assert!(with(2, r));
    // Signed by a stranger, by another reporter, for another contract, and not at all.
    let stranger = SigningKey::from_bytes(&[9; 32]);
    assert!(with(0, t.signed(&stranger, &t.id, 0, m.end_ts, &end[0])));
    assert!(with(0, t.signed(&t.keys[1], &t.id, 0, m.end_ts, &end[0])));
    let twin = t.env.register(LiveContract, (t.xlm.clone(), t.c.coins(), t.c.reporters()));
    assert!(with(0, t.signed(&t.keys[0], &twin, 0, m.end_ts, &end[0])));
    let mut r = good.reports.get(0).unwrap();
    r.sig = BytesN::from_array(&t.env, &[0; 64]);
    assert!(with(0, r));
    // For another network.
    let here = t.env.ledger().network_id();
    t.env.ledger().set_network_id([7; 32]);
    let elsewhere = t.signed(&t.keys[0], &t.id, 0, m.end_ts, &end[0]);
    t.env.ledger().set_network_id(here.to_array());
    assert!(with(0, elsewhere));
    // One reporter twice, and one that doesn't exist.
    let mut twice = good.clone();
    twice.reports.set(1, good.reports.get(0).unwrap());
    assert_eq!(t.c.try_finish(&a, &1, &first, &twice), Err(Ok(Error::WrongReporter)));
    let mut fourth = good.clone();
    fourth.reports.push_back(t.signed(&stranger, &t.id, 3, m.end_ts, &end[0]));
    assert_eq!(t.c.try_finish(&a, &1, &first, &fourth), Err(Ok(Error::WrongReporter)));
    // Nothing has moved, and the right ones do it.
    assert_eq!((t.c.get(&a, &1), t.money(&a, &b)), (m, (9 * XLM, 9 * XLM, 2 * XLM)));
    assert_eq!(t.c.finish(&a, &1, &first, &good).winner, Some(b));
}

#[test]
fn nobody_finishes_before_the_end() {
    let t = setup();
    let (a, _, m) = t.matched((0, 1), 1);
    let ticks = (t.tick(m.start_ts, &START), t.tick(m.end_ts, &after([9, 1, 0, 0])));
    for at in [m.joined_at, m.start_ts, m.end_ts - AHEAD - 1] {
        t.at(at);
        assert_eq!(t.c.try_finish(&a, &1, &ticks.0, &ticks.1), Err(Ok(Error::StillRacing)));
        assert_eq!(t.c.try_call_off(&a, &1), Err(Ok(Error::TooEarly)));
    }
    // The newest ledger is always a few seconds old: with the signed last second in hand nobody has to wait for the next one.
    t.at(m.end_ts - AHEAD);
    assert_eq!(t.c.finish(&a, &1, &ticks.0, &ticks.1).status, Status::Won);
}

#[test]
fn a_loser_cannot_leave_out_the_exchange_that_is_bad_for_him() {
    // On Kraken BTC did better, on the other two ETH did. With Kraken and OKX alone BTC would win.
    let mut end = after([1, 5, 0, 0]);
    end[0] = after([90, 0, 0, 0])[0];
    let t = setup();
    let (a, b, m) = t.matched((0, 1), 1);
    let (s, e) = (m.start_ts, m.end_ts);
    for at in [e, e + ALL_THREE - 1] {
        t.at(at);
        for who in [&[0, 1][..], &[1, 2], &[0, 2], &[0], &[]] {
            assert_eq!(t.c.try_finish(&a, &1, &t.of(who, s, &START), &t.tick(e, &end)), Err(Ok(Error::MissingReports)));
            assert_eq!(t.c.try_finish(&a, &1, &t.tick(s, &START), &t.of(who, e, &end)), Err(Ok(Error::MissingReports)));
        }
    }
    let r = t.c.finish(&a, &1, &t.tick(s, &START), &t.tick(e, &end));
    assert_eq!((r.a_score, r.b_score, r.winner), (10_000, 50_000, Some(b)));
}

#[test]
fn if_a_reporter_is_gone_two_are_enough_after_a_minute() {
    let t = setup();
    let (a, b, m) = t.matched((0, 1), 1);
    let (s, e) = (m.start_ts, m.end_ts);
    let mut end = after([4, 8, 0, 0]);
    end[2] = after([6, 20, 0, 0])[2];
    t.at(e + ALL_THREE);
    // Each signature counts only where it is at both ends.
    assert_eq!(t.c.try_finish(&a, &1, &t.of(&[0, 1], s, &START), &t.of(&[1, 2], e, &end)), Err(Ok(Error::MissingPrices)));
    assert_eq!(t.c.try_finish(&a, &1, &t.of(&[0], s, &START), &t.tick(e, &end)), Err(Ok(Error::MissingReports)));
    let r = t.c.finish(&a, &1, &t.of(&[2, 1], s, &START), &t.of(&[1, 2], e, &end));
    // Halfway between the two.
    assert_eq!((r.a_score, r.b_score, r.winner), (50_000, 140_000, Some(b)));
    assert_eq!(r.seen.len(), 2);
}

#[test]
fn an_exchange_without_a_price_does_not_count_and_two_decide() {
    for (start_gone, coin) in [(true, 0), (true, 1), (false, 0), (false, 1)] {
        let t = setup();
        let (a, b, m) = t.matched((0, 1), 1);
        let (mut s, mut e) = (START, after([7, 3, 0, 0]));
        (if start_gone { &mut s } else { &mut e })[1][coin] = None;
        t.at(m.end_ts);
        let r = t.c.finish(&a, &1, &t.tick(m.start_ts, &s), &t.tick(m.end_ts, &e));
        assert_eq!((r.status, r.seen.len(), r.winner), (Status::Won, 2, Some(a.clone())));
        assert_eq!(t.money(&a, &b), (11 * XLM, 9 * XLM, 0));
    }
    // A coin that nobody picked may be missing everywhere, and a price of nothing is none.
    let t = setup();
    let (a, _, m) = t.matched((0, 1), 1);
    let (mut s, e) = (START, after([7, 3, 0, 0]));
    s.iter_mut().for_each(|x| x[2] = None);
    s[0][0] = Some(0);
    t.at(m.end_ts);
    let r = t.c.finish(&a, &1, &t.tick(m.start_ts, &s), &t.tick(m.end_ts, &e));
    assert_eq!((r.status, r.seen.len()), (Status::Won, 2));
}

#[test]
fn if_all_three_say_that_prices_are_missing_both_are_paid_back_at_once() {
    // At one end two exchanges have no BTC, or each of two lacks one of the coins, or one shows nonsense.
    let none = {
        let mut s = [START; 3];
        (s[0][0][0], s[0][1][0]) = (None, None);
        (s[1][0][0], s[1][2][1]) = (None, None);
        (s[2][0][0], s[2][1][1]) = (Some(-1), Some(MAX_PRICE + 1));
        s
    };
    for s in none {
        let t = setup();
        let (a, b, m) = t.matched((0, 1), 3);
        t.at(m.end_ts);
        // With only two of the reports nobody can turn a lost race into that.
        t.at(m.end_ts + ALL_THREE);
        let two = [&[0, 1][..], &[1, 2], &[0, 2]].map(|w| t.c.try_finish(&a, &1, &t.of(w, m.start_ts, &s), &t.tick(m.end_ts, &START)));
        assert!(two.iter().all(|r| *r == Err(Ok(Error::MissingPrices))));
        t.at(m.end_ts);
        let r = t.c.finish(&a, &1, &t.tick(m.start_ts, &s), &t.tick(m.end_ts, &after([5, 1, 0, 0])));
        assert_eq!((r.status, r.winner, r.owed.len()), (Status::NoPrice, None, 0));
        assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    }
}

#[test]
fn a_tie_pays_both_back() {
    // Nothing moved at all, and both moved alike.
    for moves in [[0, 0, 0, 0], [12, 12, 0, 0]] {
        let t = setup();
        let (a, b, m) = t.matched((0, 1), 5);
        t.at(m.end_ts);
        let r = t.c.finish(&a, &1, &t.tick(m.start_ts, &START), &t.tick(m.end_ts, &after(moves)));
        assert_eq!((r.status, r.winner, r.a_score), (Status::Even, None, moves[0] * 10_000));
        assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    }
}

#[test]
fn if_the_reporters_stop_both_get_their_stake_back_after_an_hour_whoever_calls() {
    let t = setup();
    let (a, b, m) = t.matched((2, 3), 4);
    let ticks = (t.tick(m.start_ts, &START), t.tick(m.end_ts, &after([0, 0, 1, 2])));
    t.at(m.end_ts + TOO_LATE - 1);
    assert_eq!(t.c.try_call_off(&a, &1), Err(Ok(Error::TooEarly)));
    // From then on that is the only way, so that a winner and a loser don't race each other.
    t.at(m.end_ts + TOO_LATE);
    assert_eq!(t.c.try_finish(&a, &1, &ticks.0, &ticks.1), Err(Ok(Error::TooLate)));
    t.env.set_auths(&[]);
    let r = t.c.call_off(&a, &1);
    assert!(t.env.auths().is_empty());
    assert_eq!((r.status, r.winner, r.seen.len()), (Status::TooLate, None, 0));
    assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    assert_eq!(t.c.try_call_off(&a, &1), Err(Ok(Error::AlreadyOver)));
}

#[test]
fn opening_needs_a_known_coin_the_smallest_stake_and_no_other_open_bout() {
    let t = setup();
    let a = t.player(10);
    assert_eq!(t.c.try_open(&a, &t.coin(0), &(MIN_STAKE - 1)), Err(Ok(Error::StakeTooSmall)));
    assert_eq!(t.c.try_open(&a, &t.coin(0), &-XLM), Err(Ok(Error::StakeTooSmall)));
    assert_eq!(t.c.try_open(&a, &symbol_short!("NOPE"), &XLM), Err(Ok(Error::UnknownCoin)));
    assert!(t.c.try_open(&a, &t.coin(0), &(11 * XLM)).is_err()); // more than the player has
    assert_eq!((t.c.opened(&a), t.balance(&a)), (0, 10 * XLM));
    assert_eq!(t.c.open(&a, &t.coin(0), &MIN_STAKE), 1);
    assert_eq!(t.c.try_open(&a, &t.coin(1), &XLM), Err(Ok(Error::AlreadyOpen)));
    // Once somebody has joined, or it was taken back, the player may open the next one.
    t.c.join(&a, &1, &t.player(1), &t.coin(1));
    assert_eq!(t.c.open(&a, &t.coin(1), &XLM), 2);
    t.c.take_back(&a);
    assert_eq!((t.c.open(&a, &t.coin(1), &XLM), t.c.opened(&a)), (3, 3));
    assert_eq!(t.c.bouts_of(&a, &0, &9).iter().map(|b| b.status).collect::<StdVec<_>>(), [Status::Open, Status::TakenBack, Status::Matched]);
}

#[test]
fn joining_needs_another_player_and_another_coin_of_the_list() {
    let t = setup();
    let (a, b) = (t.player(10), t.player(10));
    t.c.open(&a, &t.coin(0), &(2 * XLM));
    assert_eq!(t.c.try_join(&a, &2, &b, &t.coin(1)), Err(Ok(Error::NotFound)));
    assert_eq!(t.c.try_join(&b, &1, &a, &t.coin(1)), Err(Ok(Error::NotFound)));
    assert_eq!(t.c.try_join(&a, &1, &a, &t.coin(1)), Err(Ok(Error::CannotFightYourself)));
    assert_eq!(t.c.try_join(&a, &1, &b, &t.coin(0)), Err(Ok(Error::SameCoin)));
    assert_eq!(t.c.try_join(&a, &1, &b, &symbol_short!("NOPE")), Err(Ok(Error::UnknownCoin)));
    let nothing = Tick { at: 0, reports: Vec::new(&t.env) };
    assert_eq!(t.c.try_finish(&a, &1, &nothing, &nothing), Err(Ok(Error::NotMatched)));
    assert_eq!(t.c.try_call_off(&a, &1), Err(Ok(Error::NotMatched)));
    assert!(t.c.try_join(&a, &1, &t.player(1), &t.coin(1)).is_err()); // has 1 XLM, 2 are needed
    assert_eq!((t.balance(&t.id), t.c.get(&a, &1).status), (2 * XLM, Status::Open));
    t.c.join(&a, &1, &b, &t.coin(1));
    assert_eq!(t.c.try_join(&a, &1, &t.player(5), &t.coin(2)), Err(Ok(Error::NotOpen)));
}

#[test]
fn if_no_rival_comes_only_the_owner_takes_the_stake_back_even_months_later() {
    let t = setup();
    let env = &t.env;
    let a = t.player(10);
    // Without the owner's signature nothing moves.
    t.c.open(&a, &t.coin(0), &(7 * XLM));
    env.set_auths(&[]);
    assert!(t.c.try_take_back(&a).is_err());
    assert_eq!(t.balance(&t.id), 7 * XLM);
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
    assert_eq!((auths.len(), &auths[0].0), (1, &a));
    assert_eq!((t.balance(&a), t.balance(&t.id)), (10 * XLM, 0));
    assert_eq!(t.c.get(&a, &1).status, Status::TakenBack);
    assert_eq!(t.c.try_take_back(&a), Err(Ok(Error::NotOpen)));
    assert_eq!(t.c.try_take_back(&t.player(1)), Err(Ok(Error::NotFound)));
}

#[test]
fn a_player_who_cannot_receive_never_holds_up_the_others_money() {
    // An asset whose issuer can lock a balance stands in for an account that was closed.
    let env = Env::default();
    env.mock_all_auths();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    let t = setup_on(env, sac.address());
    let lock = StellarAssetClient::new(&t.env, &t.xlm);
    let (a, b, m) = t.matched((0, 1), 2);
    lock.set_authorized(&a, &false);
    t.at(m.end_ts);
    let even = (t.tick(m.start_ts, &START), t.tick(m.end_ts, &START));
    let r = t.c.finish(&a, &1, &even.0, &even.1);
    assert_eq!((r.status, &r.owed), (Status::Even, &vec![&t.env, a.clone()]));
    assert_eq!(t.money(&a, &b), (8 * XLM, 10 * XLM, 2 * XLM));
    // Trying again pays nobody twice, and nothing is lost: once the account can receive, its own stake goes there.
    assert_eq!(t.c.call_off(&a, &1).owed.len(), 1);
    assert_eq!(t.money(&a, &b), (8 * XLM, 10 * XLM, 2 * XLM));
    lock.set_authorized(&a, &true);
    let r = t.c.call_off(&a, &1);
    assert_eq!((r.status, r.owed.len()), (Status::Even, 0));
    assert_eq!(t.money(&a, &b), (10 * XLM, 10 * XLM, 0));
    assert_eq!(t.c.try_call_off(&a, &1), Err(Ok(Error::AlreadyOver)));
    // A winner who can't receive doesn't lose to the other one either: the bout waits, and after an hour both stakes go back.
    let (a, b, m) = t.matched((0, 1), 2);
    lock.set_authorized(&a, &false);
    t.at(m.end_ts);
    assert!(t.c.try_finish(&a, &1, &t.tick(m.start_ts, &START), &t.tick(m.end_ts, &after([2, 1, 0, 0]))).is_err());
    assert_eq!(t.c.get(&a, &1), m);
    t.at(m.end_ts + TOO_LATE);
    assert_eq!(t.c.call_off(&a, &1).owed, vec![&t.env, a.clone()]);
    assert_eq!(t.money(&a, &b), (8 * XLM, 10 * XLM, 2 * XLM));
}

#[test]
fn a_players_bouts_go_from_the_newest_down() {
    let t = setup();
    let a = t.player(10);
    for _ in 0..30 {
        t.c.open(&a, &t.coin(0), &MIN_STAKE);
        t.c.take_back(&a);
    }
    let ns = |before, limit| t.c.bouts_of(&a, &before, &limit).iter().map(|b| b.n).collect::<StdVec<u32>>();
    assert_eq!(ns(0, 100), (6..=30).rev().collect::<StdVec<u32>>());
    assert_eq!(ns(6, 100), [5, 4, 3, 2, 1]);
    assert_eq!(ns(31, 2), [30, 29]);
    assert!(ns(1, 5).is_empty());
    assert!(t.c.bouts_of(&t.player(1), &0, &25).is_empty());
}

#[test]
fn every_step_leaves_its_event() {
    let t = setup();
    let env = &t.env;
    let (a, b) = (t.player(10), t.player(10));
    let last = |want: soroban_sdk::xdr::ContractEvent| {
        let all = env.events().all().filter_by_contract(&t.id);
        assert_eq!(all.events().last(), Some(&want));
    };
    t.c.open(&a, &t.coin(0), &XLM);
    last(Opened { opener: a.clone(), n: 1, coin: t.coin(0), stake: XLM }.to_xdr(env, &t.id));
    t.c.join(&a, &1, &b, &t.coin(1));
    let (start_ts, end_ts) = (start_after(NOW), start_after(NOW) + LENGTH);
    last(Joined { opener: a.clone(), n: 1, player: b.clone(), coin: t.coin(1), start_ts, end_ts }.to_xdr(env, &t.id));
    t.at(end_ts);
    let (first, end) = (t.tick(start_ts, &START), t.tick(end_ts, &after([1, 2, 0, 0])));
    t.c.finish(&a, &1, &first, &end);
    last(Over { opener: a.clone(), n: 1, status: Status::Won, winner: Some(b), a_score: 10_000, b_score: 20_000 }.to_xdr(env, &t.id));
    t.c.open(&a, &t.coin(0), &XLM);
    t.c.take_back(&a);
    last(TakenBack { opener: a, n: 2 }.to_xdr(env, &t.id));
}

#[test]
fn the_contract_shows_what_it_was_made_with_and_needs_three_different_reporters() {
    let t = setup();
    assert_eq!(t.c.token(), t.xlm);
    assert_eq!(t.c.coins(), Vec::from_array(&t.env, COINS.map(|c| Symbol::new(&t.env, c))));
    assert_eq!(t.c.reporters(), Vec::from_array(&t.env, core::array::from_fn::<_, 3, _>(|i| reporter(&t.env, NAMES[i], &t.keys[i]))));
    let made = |keys: &[usize]| {
        let mut who = Vec::new(&t.env);
        for &k in keys {
            who.push_back(reporter(&t.env, NAMES[k], &t.keys[k]));
        }
        let (env, xlm, coins) = (&t.env, t.xlm.clone(), t.c.coins());
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(LiveContract, (xlm, coins, who)))).is_ok()
    };
    assert!(made(&[0, 1, 2]));
    for bad in [&[0, 1][..], &[0, 1, 2, 0], &[0, 0, 1], &[0, 1, 0], &[1, 0, 0], &[]] {
        assert!(!made(bad), "{bad:?}");
    }
}

#[test]
fn the_middle_is_the_middle() {
    let env = Env::default();
    for m in [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]] {
        assert_eq!(middle(&Vec::from_array(&env, m)), 2);
    }
    assert_eq!(middle(&Vec::from_array(&env, [5, 5, -9])), 5);
    assert_eq!(middle(&Vec::from_array(&env, [-9, -9, 5])), -9);
    assert_eq!(middle(&Vec::from_array(&env, [-4, 10])), 3);
}

/* ------------------------------------------------ random runs */

/// A bout as this test thinks it stands.
struct Model {
    a: Address,
    b: Option<Address>,
    n: u32,
    coins: (usize, usize),
    stake: i128,
    ends: (u64, u64),
    shown: Option<(Shown, Shown)>,
}

/// Works the winner out again, in another way than the contract: every exchange's moves sorted, as a list.
fn winner(m: &Model, who: &[usize], s: &Shown, e: &Shown) -> Result<Option<bool>, ()> {
    let ok = |p: Option<i128>| p.filter(|p| *p > 0 && *p <= MAX_PRICE);
    let full: StdVec<(i128, i128)> = who
        .iter()
        .filter_map(|&i| {
            let of = |c: usize| Some((ok(s[i][c])?, ok(e[i][c])?)).map(|(x, y)| (y - x) * 1_000_000_000 / x);
            Some((of(m.coins.0)?, of(m.coins.1)?))
        })
        .collect();
    if full.len() < 2 {
        return Err(());
    }
    let mid = |mut v: StdVec<i128>| {
        v.sort();
        if v.len() == 3 { v[1] } else { (v[0] + v[1]) / 2 }
    };
    let (x, y) = (mid(full.iter().map(|f| f.0).collect()), mid(full.iter().map(|f| f.1).collect()));
    Ok(if x == y { None } else { Some(x > y) })
}

/// Random prices: near to each other or wild, now and then the same as before, and some missing.
fn random_shown(r: &mut StdRng, from: Option<&Shown>) -> Shown {
    let wild = r.gen_ratio(1, 5);
    let still = r.gen_ratio(1, 6);
    core::array::from_fn(|i| {
        let down = r.gen_ratio(1, 12);
        core::array::from_fn(|c| {
            if down || r.gen_ratio(1, 30) {
                return if r.gen() { None } else { Some(r.gen_range(-5..=0)) };
            }
            let base = from.and_then(|f| f[i][c]).filter(|p| *p > 0).unwrap_or(START[i][c].unwrap());
            Some(if still { base } else if wild { r.gen_range(1..=MAX_PRICE) } else { base + base / 1_000_000 * r.gen_range(-900..=900) })
        })
    })
}

#[test]
fn in_thousands_of_random_steps_no_stake_is_lost_made_or_stuck() {
    let (mut won, mut even, mut none, mut off, mut back, mut refused) = (0, 0, 0, 0, 0, 0);
    for seed in 0..40u64 {
        let mut r = StdRng::seed_from_u64(seed);
        let t = setup();
        let players: StdVec<Address> = (0..6).map(|_| t.player(1_000)).collect();
        let mut owns: std::collections::HashMap<std::string::String, i128> = players.iter().map(|p| (std::format!("{p:?}"), 1_000 * XLM)).collect();
        let mut on: StdVec<Model> = StdVec::new();
        let mut now = NOW;
        let name = |a: &Address| std::format!("{a:?}");
        for _ in 0..120 {
            now += if r.gen_ratio(1, 40) { 3_700 } else { [0, 1, 3, 9, 20, 45, 75, 130][r.gen_range(0..8)] };
            t.at(now);
            match r.gen_range(0..14) {
                0..=2 => {
                    let a = players[r.gen_range(0..6)].clone();
                    let (coin, stake) = (r.gen_range(0..4), r.gen_range(MIN_STAKE - 3..=20 * XLM));
                    let busy = on.iter().any(|m| m.a == a && m.b.is_none());
                    match t.c.try_open(&a, &t.coin(coin), &stake) {
                        Ok(Ok(n)) => {
                            assert!(!busy && stake >= MIN_STAKE);
                            *owns.get_mut(&name(&a)).unwrap() -= stake;
                            on.push(Model { a, b: None, n, coins: (coin, 9), stake, ends: (0, 0), shown: None });
                        }
                        _ => assert!(busy || stake < MIN_STAKE),
                    }
                }
                3..=5 if !on.is_empty() => {
                    let i = r.gen_range(0..on.len());
                    let (b, coin) = (players[r.gen_range(0..6)].clone(), r.gen_range(0..4));
                    let m = &mut on[i];
                    let may = m.b.is_none() && m.a != b && m.coins.0 != coin;
                    assert_eq!(t.c.try_join(&m.a, &m.n, &b, &t.coin(coin)).is_ok(), may);
                    if may {
                        *owns.get_mut(&name(&b)).unwrap() -= m.stake;
                        let x = t.c.get(&m.a, &m.n);
                        assert!(x.start_ts > now + LEAD && x.end_ts == x.start_ts + LENGTH);
                        (m.b, m.coins.1, m.ends) = (Some(b), coin, (x.start_ts, x.end_ts));
                        let s = random_shown(&mut r, None);
                        let e = random_shown(&mut r, Some(&s));
                        m.shown = Some((s, e));
                    }
                }
                6 if !on.is_empty() => {
                    let i = r.gen_range(0..on.len());
                    let m = &on[i];
                    let last = t.c.opened(&m.a) == m.n;
                    if last {
                        assert_eq!(t.c.try_take_back(&m.a).is_ok(), m.b.is_none());
                        if m.b.is_none() {
                            *owns.get_mut(&name(&m.a)).unwrap() += m.stake;
                            on.remove(i);
                            back += 1;
                        }
                    }
                }
                7 if !on.is_empty() => {
                    let i = r.gen_range(0..on.len());
                    let m = &on[i];
                    let may = m.b.is_some() && now >= m.ends.1 + TOO_LATE;
                    assert_eq!(t.c.try_call_off(&m.a, &m.n).is_ok(), may);
                    if may {
                        for p in [&m.a, m.b.as_ref().unwrap()] {
                            *owns.get_mut(&name(p)).unwrap() += m.stake;
                        }
                        on.remove(i);
                        off += 1;
                    }
                }
                _ => {
                    // The one that is due next. Older ones are left for an hour now and then, until they can only be called off.
                    let Some(i) = on.iter().rposition(|m| m.b.is_some() && now + AHEAD + 30 >= m.ends.1) else { continue };
                    let m = &on[i];
                    let (s, e) = m.shown.as_ref().unwrap();
                    let who: &[usize] = [&[0, 1, 2][..], &[0, 1, 2], &[2, 0, 1], &[0, 1], &[1, 2], &[0, 2], &[1]][r.gen_range(0..7)];
                    let early = now + AHEAD < m.ends.1;
                    let enough = who.len() == 3 || (who.len() == 2 && now >= m.ends.1 + ALL_THREE);
                    let said = winner(m, who, s, e);
                    let may = !early && now < m.ends.1 + TOO_LATE && enough && (said.is_ok() || who.len() == 3);
                    let got = t.c.try_finish(&m.a, &m.n, &t.of(who, m.ends.0, s), &t.of(who, m.ends.1, e));
                    assert_eq!(got.is_ok(), may);
                    let Ok(Ok(x)) = got else {
                        refused += 1;
                        continue;
                    };
                    let b = m.b.clone().unwrap();
                    match said {
                        Ok(Some(first)) => {
                            let w = if first { &m.a } else { &b };
                            assert_eq!((x.status, x.winner.as_ref()), (Status::Won, Some(w)));
                            *owns.get_mut(&name(w)).unwrap() += 2 * m.stake;
                            won += 1;
                        }
                        other => {
                            assert_eq!((x.status, x.winner), (if other.is_ok() { Status::Even } else { Status::NoPrice }, None));
                            for p in [&m.a, &b] {
                                *owns.get_mut(&name(p)).unwrap() += m.stake;
                            }
                            if other.is_ok() { even += 1 } else { none += 1 }
                        }
                    }
                    on.remove(i);
                }
            }
            // After every step: each player has what the test thinks, and the contract has exactly the stakes still in it.
            assert!(players.iter().all(|p| t.balance(p) == owns[&name(p)]), "seed {seed}");
            assert_eq!(t.balance(&t.id), on.iter().map(|m| m.stake * if m.b.is_some() { 2 } else { 1 }).sum::<i128>());
        }
        // Nothing is stuck: whatever is still in there comes out without any reporter.
        t.at(now + 2 * TOO_LATE);
        for m in &on {
            if m.b.is_some() {
                assert!(t.c.call_off(&m.a, &m.n).owed.is_empty());
            } else {
                t.c.take_back(&m.a);
            }
        }
        assert_eq!(t.balance(&t.id), 0);
        assert_eq!(players.iter().map(|p| t.balance(p)).sum::<i128>(), 6_000 * XLM);
    }
    // All of the ways out were walked many times.
    std::println!("won {won}, even {even}, no price {none}, called off {off}, taken back {back}, refused {refused}");
    assert!(won > 200 && even > 10 && none > 20 && off > 20 && back > 50 && refused > 100);
}
