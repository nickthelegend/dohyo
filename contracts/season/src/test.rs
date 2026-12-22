extern crate std;
use super::*;
use agon_clash::{ClashContract, ClashContractClient, Market, Side};
use agon_royale::{RoyaleContract, RoyaleContractClient};
use soroban_sdk::Env;
use std::vec::Vec as StdVec;

include!("../../shared/testkit.rs");

/// Lathra's deployed beacon, fetched from testnet.
mod lathra {
    soroban_sdk::contractimport!(file = "../fixtures/lathra_beacon.wasm");
}

const WEEK: u64 = 604_800;
const START: u64 = T0 + 300;
const FXP: [Option<i128>; 2] = [Some(107_000_000_000_000), Some(367_000_000_000_000_000)];

/// The real Clash and Royale contracts on the real Reflector wasm, with a season contract reading them.
struct T {
    k: Kit,
    clash: ClashContractClient<'static>,
    royale: RoyaleContractClient<'static>,
    s: SeasonContractClient<'static>,
    id: Address,
    now: u64,
}

fn setup() -> T {
    let k = Kit::new();
    let clash = k.env.register(ClashContract, (k.xlm.clone(), k.feeds(), 1u64));
    let beacon = k.env.register(lathra::WASM, ());
    let royale = k.env.register(RoyaleContract, (k.xlm.clone(), k.feeds(), beacon, 1u64));
    let id = k.env.register(SeasonContract, (k.xlm.clone(), clash.clone(), royale.clone(), WEEK, None::<Before>));
    T {
        clash: ClashContractClient::new(&k.env, &clash),
        royale: RoyaleContractClient::new(&k.env, &royale),
        s: SeasonContractClient::new(&k.env, &id),
        id,
        now: T0 / WEEK,
        k,
    }
}

impl T {
    fn side(&self, sym: &str, up: bool) -> Side {
        Side { market: self.k.market(sym), up }
    }

    /// Opens and matches XLM up (a) against XLM down (b) at `start`.
    fn open(&self, a: &Address, b: &Address, stake: i128, start: u64) -> u64 {
        let id = self.clash.open(a, &self.side("XLM", true), &Some(self.side("XLM", false)), &stake, &start, &1, &None);
        self.clash.join(&id, b, &self.side("XLM", false));
        id
    }

    /// Publishes the two boundary prices, so XLM up wins if `up`.
    fn bell(&self, start: u64, up: bool) {
        let o = (start - T0) as i64;
        let p = |x: f64| [Some(usd(45_000.0)), Some(usd(3_000.0)), Some(usd(x)), Some(usd(140.0))];
        self.k.push(o, &p(0.12), &FXP);
        self.k.push(o + 300, &p(if up { 0.13 } else { 0.11 }), &FXP);
        self.k.at(start + 300);
    }

    /// One settled fight that `a` (XLM up) wins.
    fn won(&self, a: &Address, b: &Address, start: u64) -> u64 {
        let id = self.open(a, b, XLM, start);
        self.bell(start, true);
        self.clash.settle(&id);
        id
    }

    fn after(&self, season: u64) {
        self.k.at((season + 1) * WEEK + GRACE);
    }

    fn name(&self, s: &str) -> String {
        String::from_str(&self.k.env, s)
    }
}

mod moved;

#[test]
fn a_win_scores_25_and_the_loser_3_read_from_the_clash_contract() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.won(&a, &b, START);
    assert!(t.s.record_clash(&id));
    let board = t.s.board(&t.now);
    assert_eq!(board.len(), 2);
    let (x, y) = (board.get(0).unwrap(), board.get(1).unwrap());
    assert_eq!((x.player, x.points, x.wins, x.fights), (a, WIN, 1, 1));
    assert_eq!((y.player, y.points, y.losses, y.fights), (b, FOUGHT, 1, 1));
}

#[test]
fn a_fight_scores_once_only() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.won(&a, &b, START);
    t.s.record_clash(&id);
    assert_eq!(t.s.try_record_clash(&id), Err(Ok(Error::AlreadyRecorded)));
    assert_eq!(t.s.score(&t.now, &a).points, WIN);
    assert_eq!(t.s.recorded(&false, &vec![&t.k.env, id, id + 1]), vec![&t.k.env, true, false]);
}

#[test]
fn unfinished_cancelled_and_made_up_fights_are_refused() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    assert_eq!(t.s.try_record_clash(&77), Err(Ok(Error::NoSuchFight)));
    assert_eq!(t.s.try_record_royale(&77), Err(Ok(Error::NoSuchFight)));
    let open = t.clash.open(&a, &t.side("XLM", true), &None, &XLM, &START, &1, &None);
    assert_eq!(t.s.try_record_clash(&open), Err(Ok(Error::NotFinal)));
    t.clash.cancel(&open);
    assert_eq!(t.s.try_record_clash(&open), Err(Ok(Error::NotFinal)));
    let matched = t.open(&a, &b, XLM, START);
    assert_eq!(t.s.try_record_clash(&matched), Err(Ok(Error::NotFinal)));
    assert_eq!(t.s.board(&t.now).len(), 0);
}

#[test]
fn a_house_bot_never_scores_and_beating_it_is_worth_less() {
    let t = setup();
    let (a, bot) = (t.k.player(10), t.k.player(10));
    t.s.declare_house(&bot, &t.name("Talos"));
    let lost = t.won(&bot, &a, START); // the bot wins this one
    assert!(t.s.record_clash(&lost));
    assert_eq!(t.s.score(&t.now, &bot).points, 0);
    assert_eq!(t.s.score(&t.now, &a).points, FOUGHT);
    let won = t.won(&a, &bot, START + 600);
    t.s.record_clash(&won);
    assert_eq!(t.s.score(&t.now, &a).points, FOUGHT + WIN_HOUSE);
    let board = t.s.board(&t.now);
    assert_eq!(board.len(), 1);
    assert_eq!(board.get(0).unwrap().player, a);
    let names = t.s.house_names(&vec![&t.k.env, a, bot]);
    assert_eq!(names, vec![&t.k.env, None, Some(t.name("Talos"))]);
}

#[test]
fn a_fight_between_two_house_bots_scores_nothing() {
    let t = setup();
    let (x, y) = (t.k.player(10), t.k.player(10));
    t.s.declare_house(&x, &t.name("Talos"));
    t.s.declare_house(&y, &t.name("Milon"));
    let id = t.won(&x, &y, START);
    assert!(!t.s.record_clash(&id));
    assert_eq!(t.s.board(&t.now).len(), 0);
}

#[test]
fn two_friends_trading_wins_stop_scoring_after_three_fights() {
    let t = setup();
    let (a, b, c) = (t.k.player(50), t.k.player(50), t.k.player(50));
    // Both corners swap sides, so the cap can't be dodged by who opens.
    let ids: StdVec<u64> =
        (0..5).map(|i| if i % 2 == 0 { t.open(&a, &b, XLM, START) } else { t.open(&b, &a, XLM, START) }).collect();
    let other = t.open(&a, &c, XLM, START);
    t.bell(START, true);
    for (i, id) in ids.iter().enumerate() {
        t.clash.settle(id);
        assert_eq!(t.s.record_clash(id), (i as u32) < PAIR_CAP);
    }
    assert_eq!(t.s.score(&t.now, &a).fights, PAIR_CAP);
    t.clash.settle(&other);
    assert!(t.s.record_clash(&other)); // a new opponent still counts
}

#[test]
fn fights_under_one_xlm_do_not_score() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.open(&a, &b, MIN_STAKE - 1, START);
    t.bell(START, true);
    t.clash.settle(&id);
    assert!(!t.s.record_clash(&id));
    assert_eq!(t.s.score(&t.now, &a).points, 0);
}

#[test]
fn a_dead_heat_scores_both_and_a_void_fight_scores_nobody() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let tie = t.clash.open(&a, &t.side("BTC", true), &Some(t.side("ETH", true)), &XLM, &START, &1, &None);
    t.clash.join(&tie, &b, &t.side("ETH", true));
    t.bell(START, true); // BTC and ETH both stay flat
    t.clash.settle(&tie);
    assert!(t.s.record_clash(&tie));
    assert_eq!((t.s.score(&t.now, &a).points, t.s.score(&t.now, &b).points), (DRAW, DRAW));
    let void = t.open(&a, &b, XLM, START + 600);
    t.k.at(START + 900 + 3_600); // Reflector never published these boundaries
    assert!(t.clash.settle(&void).stale);
    assert!(!t.s.record_clash(&void));
    assert_eq!(t.s.score(&t.now, &a).fights, 1);
}

#[test]
fn settling_late_cannot_move_a_fight_into_the_next_season() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let start = (t.now + 1) * WEEK - 600; // ends one round before the season does
    t.k.at(start - 300);
    let id = t.open(&a, &b, XLM, start);
    t.bell(start, true);
    t.k.at((t.now + 1) * WEEK + 1_800);
    t.clash.settle(&id);
    t.s.record_clash(&id);
    assert_eq!(t.s.season(), t.now + 1);
    assert_eq!(t.s.score(&t.now, &a).points, WIN);
    assert_eq!(t.s.score(&(t.now + 1), &a).points, 0);
}

#[test]
fn closing_pays_the_top_three_50_30_20_and_empties_the_pot() {
    let t = setup();
    let p: StdVec<Address> = (0..4).map(|_| t.k.player(20)).collect();
    // p0 beats p1, p2 and p3; p1 beats p2; so 75, 28, 6, 3 points.
    let ids = [
        t.open(&p[0], &p[1], XLM, START),
        t.open(&p[0], &p[2], XLM, START),
        t.open(&p[0], &p[3], XLM, START),
        t.open(&p[1], &p[2], XLM, START),
    ];
    t.bell(START, true);
    for id in ids {
        t.clash.settle(&id);
        t.s.record_clash(&id);
    }
    let order: StdVec<Address> = t.s.board(&t.now).iter().map(|s| s.player).collect();
    assert_eq!(order, p);
    let (fan, brand) = (t.k.player(100), t.k.player(100));
    t.s.sponsor(&fan, &t.now, &(30 * XLM));
    t.s.sponsor(&brand, &t.now, &(60 * XLM));
    assert_eq!(t.s.sponsor(&fan, &t.now, &(10 * XLM)), 100 * XLM);
    let sum = t.s.summary(&t.now);
    assert_eq!((sum.pot, sum.sponsors.len(), sum.sponsors.get(0).unwrap().amount), (100 * XLM, 2, 40 * XLM));
    let before: StdVec<i128> = p.iter().map(|a| t.k.balance(a)).collect();
    t.after(t.now);
    let c = t.s.close(&t.now);
    assert_eq!((c.paid.len(), c.rolled), (3, 0));
    let got: StdVec<i128> = p.iter().zip(before).map(|(a, b)| (t.k.balance(a) - b) / XLM).collect();
    assert_eq!(got, [50, 30, 20, 0]);
    assert_eq!(t.k.balance(&t.id), 0);
}

#[test]
fn a_season_closes_once_and_not_before_its_grace_is_over() {
    let t = setup();
    let (a, b) = (t.k.player(20), t.k.player(20));
    let id = t.won(&a, &b, START);
    let late = t.won(&a, &b, START + 600);
    t.s.record_clash(&id);
    t.s.sponsor(&b, &t.now, &(10 * XLM));
    assert_eq!(t.s.try_close(&t.now), Err(Ok(Error::TooEarly)));
    t.k.at((t.now + 1) * WEEK + GRACE - 1);
    assert_eq!(t.s.try_close(&t.now), Err(Ok(Error::TooEarly)));
    t.after(t.now);
    t.s.close(&t.now);
    let paid = t.k.balance(&a);
    assert_eq!(t.s.try_close(&t.now), Err(Ok(Error::SeasonClosed)));
    // A result that shows up after the prizes went out can't rewrite the board.
    assert_eq!(t.s.try_record_clash(&late), Err(Ok(Error::SeasonClosed)));
    assert_eq!(t.k.balance(&a), paid);
}

#[test]
fn unclaimed_shares_roll_into_the_season_running_at_close() {
    let t = setup();
    let (a, b) = (t.k.player(20), t.k.player(20));
    let id = t.won(&a, &b, START);
    t.s.record_clash(&id);
    t.s.sponsor(&t.k.player(100), &t.now, &(100 * XLM));
    // Nobody closed it for two seasons; the empty one after it was closed first.
    t.after(t.now + 1);
    t.s.close(&(t.now + 1));
    let c = t.s.close(&t.now);
    assert_eq!((c.rolled, c.into), (20 * XLM, t.now + 2)); // no third place
    assert_eq!(t.s.summary(&(t.now + 2)).pot, 20 * XLM);
    assert_eq!(t.k.balance(&t.id), 20 * XLM);
}

#[test]
fn an_empty_season_rolls_its_whole_pot() {
    let t = setup();
    t.s.sponsor(&t.k.player(100), &t.now, &(40 * XLM));
    t.after(t.now);
    let c = t.s.close(&t.now);
    assert_eq!((c.paid.len(), c.rolled), (0, 40 * XLM));
    assert_eq!(t.s.summary(&(t.now + 1)).pot, 40 * XLM);
}

#[test]
fn a_winner_who_cannot_receive_does_not_block_the_others() {
    // A token whose issuer can freeze an account, so one transfer fails for real.
    let k = Kit::new();
    let sac = k.env.register_stellar_asset_contract_v2(Address::generate(&k.env));
    sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    let (token, admin) = (TokenClient::new(&k.env, &sac.address()), StellarAssetClient::new(&k.env, &sac.address()));
    let clash = ClashContractClient::new(&k.env, &k.env.register(ClashContract, (k.xlm.clone(), k.feeds(), 1u64)));
    let id = k.env.register(SeasonContract, (sac.address(), clash.address.clone(), clash.address.clone(), WEEK, None::<Before>));
    let s = SeasonContractClient::new(&k.env, &id);
    let t = T { clash, royale: RoyaleContractClient::new(&k.env, &id), s, id, now: T0 / WEEK, k };
    let (a, b, rich) = (t.k.player(20), t.k.player(20), t.k.player(1));
    let fight = t.won(&a, &b, START);
    t.s.record_clash(&fight);
    admin.mint(&rich, &MIN_SPONSOR);
    t.s.sponsor(&rich, &t.now, &MIN_SPONSOR);
    admin.mint(&a, &1);
    admin.set_authorized(&a, &false);
    t.after(t.now);
    let c = t.s.close(&t.now);
    assert_eq!(c.paid.len(), 1);
    assert_eq!(c.paid.get(0).unwrap().who, b);
    assert_eq!(token.balance(&b), MIN_SPONSOR * 30 / 100);
    assert_eq!(c.rolled, MIN_SPONSOR * 70 / 100);
}

#[test]
fn a_player_with_points_cannot_become_a_house_bot_to_game_the_board() {
    let t = setup();
    let (a, b) = (t.k.player(20), t.k.player(20));
    let id = t.won(&a, &b, START);
    t.s.record_clash(&id);
    assert_eq!(t.s.try_declare_house(&a, &t.name("Me")), Err(Ok(Error::AlreadyScored)));
    assert_eq!(t.s.try_declare_house(&t.k.player(1), &t.name("")), Err(Ok(Error::BadName)));
}

#[test]
fn sponsoring_needs_the_sponsors_signature_and_a_season_that_can_still_pay() {
    let t = setup();
    let fan = t.k.player(100);
    assert_eq!(t.s.try_sponsor(&fan, &(t.now - 1), &XLM), Err(Ok(Error::BadSeason)));
    assert_eq!(t.s.try_sponsor(&fan, &(t.now + MAX_AHEAD + 1), &XLM), Err(Ok(Error::BadSeason)));
    assert_eq!(t.s.try_sponsor(&fan, &t.now, &(MIN_SPONSOR - 1)), Err(Ok(Error::AmountTooSmall)));
    t.k.env.set_auths(&[]);
    assert!(t.s.try_sponsor(&fan, &t.now, &XLM).is_err());
    assert!(t.s.try_declare_house(&fan, &t.name("Not me")).is_err());
    assert_eq!(t.k.balance(&fan), 100 * XLM);
}

#[test]
fn players_level_on_points_keep_the_order_they_got_there() {
    let t = setup();
    let p: StdVec<Address> = (0..4).map(|_| t.k.player(20)).collect();
    let ids = [t.open(&p[0], &p[1], XLM, START), t.open(&p[2], &p[3], XLM, START)];
    t.bell(START, true);
    for id in ids {
        t.clash.settle(&id);
        t.s.record_clash(&id);
    }
    let order: StdVec<Address> = t.s.board(&t.now).iter().map(|s| s.player).collect();
    assert_eq!(order, [p[0].clone(), p[2].clone(), p[1].clone(), p[3].clone()]);
}

fn pool(t: &T, symbols: &[&str]) -> soroban_sdk::Vec<agon_royale::Market> {
    let mut v = soroban_sdk::Vec::new(&t.k.env);
    for s in symbols {
        let m = t.k.market(s);
        v.push_back(agon_royale::Market { feed: m.feed, symbol: m.symbol });
    }
    v
}

/// A real drand round: the start boundary it deals for, and its signature.
fn drand(env: &Env, draw: usize) -> (u64, BytesN<96>) {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/drand-quicknet.json")).unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let d = &v["rounds"][draw];
    let hex = d["signature_uncompressed"].as_str().unwrap();
    let sig: StdVec<u8> = (0..192).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect();
    (d["start_ts"].as_u64().unwrap(), BytesN::from_array(env, &sig.try_into().unwrap()))
}

/// Runs a real royale on real drand and Reflector data; the first entrant's coin always leads.
fn royale(t: &T, stake: i128, fighters: &[Address], draw: usize) -> u64 {
    let (start, sig) = drand(&t.k.env, draw);
    let pool = pool(t, &CRYPTO);
    let id = t.royale.create(&fighters[0], &stake, &start, &(fighters.len() as u32), &pool, &Some(0));
    for (i, f) in fighters.iter().enumerate().skip(1) {
        t.royale.join(&id, f, &Some(i as u32));
    }
    t.k.at(start + 6);
    t.royale.start(&id, &Some(sig));
    let base = [45_000.0, 3_000.0, 0.12, 140.0];
    for k in 0..fighters.len() as u64 {
        let p: StdVec<Option<i128>> =
            base.iter().enumerate().map(|(i, x)| Some(usd(x * (1.0 - 0.001 * (k as f64) * i as f64)))).collect();
        t.k.push((start - T0 + 300 * k) as i64, &p, &FXP);
        if k > 0 {
            t.k.at(start + 300 * k);
            t.royale.advance(&id);
        }
    }
    id
}

#[test]
fn a_royale_scores_ten_per_player_outlasted_and_four_per_house_bot() {
    let t = setup();
    let (a, b, bot) = (t.k.player(20), t.k.player(20), t.k.player(20));
    t.s.declare_house(&bot, &t.name("Atalanta"));
    let id = royale(&t, XLM, &[a.clone(), b.clone(), bot.clone()], 0);
    assert!(t.s.record_royale(&id));
    let s = t.s.score(&t.now, &a);
    assert_eq!((s.points, s.crowns), (OUTLAST + OUTLAST_HOUSE, 1));
    assert_eq!(t.s.score(&t.now, &b).points, FOUGHT);
    assert_eq!(t.s.score(&t.now, &bot).points, 0);
    assert_eq!(t.s.try_record_royale(&id), Err(Ok(Error::AlreadyRecorded)));
}

#[test]
fn a_running_royale_is_not_a_result() {
    let t = setup();
    let id = t.royale.create(&t.k.player(5), &XLM, &START, &2, &pool(&t, &["BTC", "ETH"]), &None);
    assert_eq!(t.s.try_record_royale(&id), Err(Ok(Error::NotFinal)));
}
