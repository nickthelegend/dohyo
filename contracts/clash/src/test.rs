extern crate std;
use super::*;
use soroban_sdk::Env;

include!("../../shared/testkit.rs");

struct T {
    k: Kit,
    c: ClashContractClient<'static>,
    id: Address,
}

fn setup() -> T {
    let k = Kit::new();
    let id = k.env.register(ClashContract, (k.xlm.clone(), k.feeds(), 1u64));
    let c = ClashContractClient::new(&k.env, &id);
    T { k, c, id }
}

fn side(t: &T, sym: &str, up: bool) -> Side {
    Side { market: t.k.market(sym), up }
}

const START: u64 = T0 + 300;

/// Prices for CRYPTO = [BTC, ETH, XLM, SOL].
fn crypto(btc: f64, eth: f64, xlm: f64, sol: f64) -> [Option<i128>; 4] {
    [Some(usd(btc)), Some(usd(eth)), Some(usd(xlm)), Some(usd(sol))]
}
const FXP: [Option<i128>; 2] = [Some(107_000_000_000_000), Some(367_000_000_000_000_000)];

#[test]
fn up_beats_down_and_the_winner_takes_both_stakes() {
    let t = setup();
    let (a, b) = (t.k.player(100), t.k.player(100));
    let id = t.c.open(&a, &side(&t, "XLM", true), &Some(side(&t, "XLM", false)), &(5 * XLM), &START, &1, &None);
    t.c.join(&id, &b, &side(&t, "XLM", false));
    assert_eq!(t.k.balance(&t.id), 10 * XLM);
    t.k.push(300, &crypto(45_000.0, 3_000.0, 0.1190, 140.0), &FXP);
    t.k.push(600, &crypto(45_000.0, 3_000.0, 0.1195, 140.0), &FXP);
    t.k.at(START + 300);
    let r = t.c.settle(&id);
    assert_eq!(r.status, Status::Settled);
    assert_eq!(r.winner, Some(a.clone()));
    assert!(r.a_score > 0 && r.b_score < 0);
    assert_eq!(t.k.balance(&a), 105 * XLM);
    assert_eq!(t.k.balance(&b), 95 * XLM);
    assert_eq!(t.k.balance(&t.id), 0);
    assert_eq!(r.a_start, usd(0.1190));
    assert_eq!(r.a_end, usd(0.1195));
}

#[test]
fn my_coin_beats_your_coin_on_relative_move() {
    let t = setup();
    let (a, b) = (t.k.player(50), t.k.player(50));
    // BTC +1% vs ETH +2%: ETH wins although BTC moved more dollars.
    let id = t.c.open(&a, &side(&t, "BTC", true), &Some(side(&t, "ETH", true)), &(5 * XLM), &START, &3, &None);
    t.c.join(&id, &b, &side(&t, "ETH", true));
    t.k.push(300, &crypto(45_000.0, 3_000.0, 0.12, 140.0), &FXP);
    t.k.push(1_200, &crypto(45_450.0, 3_060.0, 0.12, 140.0), &FXP);
    t.k.at(START + 900);
    let r = t.c.settle(&id);
    assert_eq!(r.winner, Some(b.clone()));
    assert_eq!(r.a_score, 10_000_000); // +1.0% of SCORE_SCALE
    assert_eq!(r.b_score, 20_000_000);
    assert_eq!(t.k.balance(&b), 55 * XLM);
}

#[test]
fn gold_against_bitcoin_reads_two_pinned_feeds() {
    let t = setup();
    let (a, b) = (t.k.player(20), t.k.player(20));
    let id = t.c.open(&a, &side(&t, "XAU", true), &Some(side(&t, "BTC", true)), &(2 * XLM), &START, &1, &None);
    t.c.join(&id, &b, &side(&t, "BTC", true));
    t.k.push(300, &crypto(45_000.0, 3_000.0, 0.12, 140.0), &[Some(usd(1.07)), Some(usd(3_670.0))]);
    t.k.push(600, &crypto(44_900.0, 3_000.0, 0.12, 140.0), &[Some(usd(1.07)), Some(usd(3_671.0))]);
    t.k.at(START + 300);
    let r = t.c.settle(&id);
    assert_eq!(r.winner, Some(a));
}

#[test]
fn an_exact_tie_refunds_both() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "SOL", true), &Some(side(&t, "SOL", false)), &(3 * XLM), &START, &1, &None);
    t.c.join(&id, &b, &side(&t, "SOL", false));
    t.k.push(300, &crypto(1.0, 1.0, 1.0, 140.0), &FXP);
    t.k.push(600, &crypto(2.0, 2.0, 2.0, 140.0), &FXP);
    t.k.at(START + 300);
    let r = t.c.settle(&id);
    assert_eq!(r.status, Status::Refunded);
    assert_eq!(r.winner, None);
    assert!(!r.stale);
    assert_eq!(t.k.balance(&a), 10 * XLM);
    assert_eq!(t.k.balance(&b), 10 * XLM);
    assert_eq!(t.c.stats(&a).draws, 1);
}

#[test]
fn joining_at_or_after_the_start_boundary_is_refused() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None);
    t.k.at(START);
    assert_eq!(t.c.try_join(&id, &b, &side(&t, "BTC", false)), Err(Ok(Error::LateJoin)));
    t.k.at(START + 1_000);
    assert_eq!(t.c.try_join(&id, &b, &side(&t, "BTC", false)), Err(Ok(Error::LateJoin)));
    assert_eq!(t.k.balance(&b), 10 * XLM);
}

#[test]
fn nobody_opens_or_joins_later_than_four_minutes_before_the_bell() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let s = side(&t, "BTC", true);
    let ids: [u64; 3] = core::array::from_fn(|_| t.c.open(&a, &s, &None, &XLM, &START, &1, &None));
    for (left, id) in [(241, ids[0]), (240, ids[1])] {
        t.k.at(START - left);
        t.c.open(&a, &s, &None, &XLM, &START, &1, &None);
        t.c.join(&id, &b, &side(&t, "ETH", true));
        assert_eq!(t.c.get(&id).status, Status::Matched);
    }
    for left in [239, 60, 1] {
        t.k.at(START - left);
        assert_eq!(t.c.try_open(&a, &s, &None, &XLM, &START, &1, &None), Err(Ok(Error::BellTooClose)));
        assert_eq!(t.c.try_join(&ids[2], &b, &side(&t, "ETH", true)), Err(Ok(Error::BellTooClose)));
    }
    assert_eq!((t.k.balance(&a), t.k.balance(&b)), (5 * XLM, 8 * XLM));
    // Nobody came, and the creator still gets the stake back before the bell.
    t.c.cancel(&ids[2]);
    assert_eq!(t.k.env.auths()[0].0, a);
    assert_eq!(t.k.balance(&a), 6 * XLM);
}

#[test]
fn a_new_contract_carries_on_above_the_numbers_of_the_one_before() {
    let k = Kit::new();
    let id = k.env.register(ClashContract, (k.xlm.clone(), k.feeds(), 1_000u64));
    let c = ClashContractClient::new(&k.env, &id);
    let t = T { k, c, id };
    assert_eq!((t.c.first_id(), t.c.count(), t.c.list(&0, &25).len()), (1_000, 0, 0));
    let a = t.k.player(10);
    for n in 1_000..1_003u64 {
        assert_eq!(t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None), n);
    }
    assert_eq!(t.c.count(), 3);
    let ids: std::vec::Vec<u64> = t.c.list(&0, &25).iter().map(|c| c.id).collect();
    assert_eq!(ids, [1_002, 1_001, 1_000]);
    assert_eq!(t.c.list(&1_000, &25).len(), 0);
    assert_eq!(t.c.try_get(&999), Err(Ok(Error::NotFound)));
}

#[test]
fn settling_twice_is_refused() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "ETH", true), &Some(side(&t, "ETH", false)), &XLM, &START, &1, &None);
    t.c.join(&id, &b, &side(&t, "ETH", false));
    t.k.push(300, &crypto(1.0, 3_000.0, 1.0, 1.0), &FXP);
    t.k.push(600, &crypto(1.0, 2_990.0, 1.0, 1.0), &FXP);
    t.k.at(START + 300);
    t.c.settle(&id);
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::AlreadySettled)));
    assert_eq!(t.k.balance(&b), 11 * XLM);
    assert_eq!(t.k.balance(&t.id), 0);
}

#[test]
fn settling_before_the_end_boundary_is_refused() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "BTC", true), &Some(side(&t, "BTC", false)), &XLM, &START, &2, &None);
    t.c.join(&id, &b, &side(&t, "BTC", false));
    t.k.push(300, &crypto(45_000.0, 1.0, 1.0, 1.0), &FXP);
    t.k.push(600, &crypto(46_000.0, 1.0, 1.0, 1.0), &FXP);
    t.k.at(START + 300); // one of two rounds done
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::TooEarly)));
    t.k.at(START + 599);
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::TooEarly)));
}

#[test]
fn a_stale_oracle_blocks_settlement_then_voids_the_fight() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "XLM", true), &Some(side(&t, "XLM", false)), &(2 * XLM), &START, &1, &None);
    t.c.join(&id, &b, &side(&t, "XLM", false));
    t.k.push(300, &crypto(1.0, 1.0, 0.12, 1.0), &FXP);
    // The end round publishes BTC/ETH/SOL but skips XLM.
    t.k.push(600, &[Some(usd(1.0)), Some(usd(1.0)), None, Some(usd(1.0))], &FXP);
    t.k.at(START + 300);
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::OraclePending)));
    // A later XLM price must not stand in for the missing boundary price.
    t.k.push(900, &crypto(1.0, 1.0, 0.13, 1.0), &FXP);
    t.k.at(START + 300 + STALE_GRACE - 1);
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::OraclePending)));
    t.k.at(START + 300 + STALE_GRACE);
    let r = t.c.settle(&id);
    assert!(r.stale);
    assert_eq!(r.status, Status::Refunded);
    assert_eq!(r.winner, None);
    assert_eq!(t.k.balance(&a), 10 * XLM);
    assert_eq!(t.k.balance(&b), 10 * XLM);
}

#[test]
fn a_missing_start_price_is_also_stale() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "BTC", true), &Some(side(&t, "ETH", true)), &XLM, &START, &1, &None);
    t.c.join(&id, &b, &side(&t, "ETH", true));
    t.k.push(300, &[None, Some(usd(3_000.0)), None, None], &FXP);
    t.k.push(600, &crypto(45_000.0, 3_100.0, 1.0, 1.0), &FXP);
    t.k.at(START + 300);
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::OraclePending)));
}

#[test]
fn corner_rules() {
    let t = setup();
    let (a, b, c) = (t.k.player(10), t.k.player(10), t.k.player(10));
    // Same side as the creator.
    let id = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None);
    assert_eq!(t.c.try_join(&id, &b, &side(&t, "BTC", true)), Err(Ok(Error::SameSide)));
    assert_eq!(t.c.try_join(&id, &a, &side(&t, "BTC", false)), Err(Ok(Error::CannotFightYourself)));
    // An open challenge lets the joiner pick any other side.
    t.c.join(&id, &b, &side(&t, "SOL", true));
    assert_eq!(t.c.get(&id).b, side(&t, "SOL", true));
    assert_eq!(t.c.try_join(&id, &c, &side(&t, "ETH", true)), Err(Ok(Error::NotOpen)));
    // An offered corner must be taken as offered.
    let id2 = t.c.open(&a, &side(&t, "BTC", true), &Some(side(&t, "ETH", true)), &XLM, &START, &1, &None);
    assert_eq!(t.c.try_join(&id2, &b, &side(&t, "SOL", true)), Err(Ok(Error::WrongSide)));
    // Invites.
    let id3 = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &Some(b.clone()));
    assert_eq!(t.c.try_join(&id3, &c, &side(&t, "BTC", false)), Err(Ok(Error::NotInvited)));
    t.c.join(&id3, &b, &side(&t, "BTC", false));
    assert_eq!(
        t.c.try_open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &Some(a.clone())),
        Err(Ok(Error::CannotFightYourself))
    );
    assert_eq!(
        t.c.try_open(&a, &side(&t, "BTC", true), &Some(side(&t, "BTC", true)), &XLM, &START, &1, &None),
        Err(Ok(Error::SameSide))
    );
}

#[test]
fn open_validates_stake_start_rounds_and_market() {
    let t = setup();
    let a = t.k.player(10);
    let s = side(&t, "BTC", true);
    assert_eq!(t.c.try_open(&a, &s, &None, &(MIN_STAKE - 1), &START, &1, &None), Err(Ok(Error::StakeTooSmall)));
    assert_eq!(t.c.try_open(&a, &s, &None, &XLM, &(START + 1), &1, &None), Err(Ok(Error::BadStart)));
    t.k.at(START);
    assert_eq!(t.c.try_open(&a, &s, &None, &XLM, &START, &1, &None), Err(Ok(Error::BadStart)));
    t.k.at(T0);
    assert_eq!(t.c.try_open(&a, &s, &None, &XLM, &(T0 + 86_400), &1, &None), Err(Ok(Error::BadStart)));
    assert_eq!(t.c.try_open(&a, &s, &None, &XLM, &START, &0, &None), Err(Ok(Error::BadRounds)));
    assert_eq!(t.c.try_open(&a, &s, &None, &XLM, &START, &(MAX_ROUNDS + 1), &None), Err(Ok(Error::BadRounds)));
    let doge = Side { market: Market { feed: 0, symbol: Symbol::new(&t.k.env, "DOGE") }, up: true };
    assert_eq!(t.c.try_open(&a, &doge, &None, &XLM, &START, &1, &None), Err(Ok(Error::UnknownMarket)));
    let bad_feed = Side { market: Market { feed: 7, symbol: Symbol::new(&t.k.env, "BTC") }, up: true };
    assert_eq!(t.c.try_open(&a, &bad_feed, &None, &XLM, &START, &1, &None), Err(Ok(Error::UnknownMarket)));
    assert_eq!(t.k.balance(&a), 10 * XLM);
}

#[test]
fn cancel_rules() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "BTC", true), &None, &(4 * XLM), &START, &1, &None);
    assert_eq!(t.k.balance(&a), 6 * XLM);
    t.c.cancel(&id);
    assert_eq!(t.k.balance(&a), 10 * XLM);
    assert_eq!(t.c.try_cancel(&id), Err(Ok(Error::NotOpen)));
    // A matched clash can't be cancelled.
    let id2 = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None);
    t.c.join(&id2, &b, &side(&t, "BTC", false));
    assert_eq!(t.c.try_cancel(&id2), Err(Ok(Error::NotOpen)));
    assert_eq!(t.c.try_settle(&id), Err(Ok(Error::AlreadySettled)));
}

#[test]
fn only_the_creator_can_cancel_before_start_but_anyone_after() {
    let t = setup();
    let a = t.k.player(10);
    let id = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None);
    t.c.cancel(&id);
    let auths = t.k.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, a);
    let id2 = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None);
    t.k.at(START + 5);
    t.c.cancel(&id2);
    assert!(t.k.env.auths().is_empty());
    assert_eq!(t.k.balance(&a), 10 * XLM);
}

#[test]
fn open_and_join_need_the_fighters_auth() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "BTC", true), &None, &XLM, &START, &1, &None);
    assert_eq!(t.k.env.auths()[0].0, a);
    t.c.join(&id, &b, &side(&t, "BTC", false));
    assert_eq!(t.k.env.auths()[0].0, b);
    t.k.push(300, &crypto(1.0, 1.0, 1.0, 1.0), &FXP);
    t.k.push(600, &crypto(2.0, 1.0, 1.0, 1.0), &FXP);
    t.k.at(START + 300);
    t.c.settle(&id);
    assert!(t.k.env.auths().is_empty(), "settle is permissionless");
}

#[test]
fn stats_and_listing() {
    let t = setup();
    let (a, b) = (t.k.player(30), t.k.player(30));
    for _ in 0..3 {
        let id = t.c.open(&a, &side(&t, "BTC", true), &Some(side(&t, "BTC", false)), &XLM, &START, &1, &None);
        t.c.join(&id, &b, &side(&t, "BTC", false));
    }
    t.k.push(300, &crypto(100.0, 1.0, 1.0, 1.0), &FXP);
    t.k.push(600, &crypto(101.0, 1.0, 1.0, 1.0), &FXP);
    t.k.at(START + 300);
    for id in 1..=3u64 {
        t.c.settle(&id);
    }
    let sa = t.c.stats(&a);
    assert_eq!((sa.fights, sa.wins, sa.losses), (3, 3, 0));
    assert_eq!(sa.returned - sa.staked, 3 * XLM);
    let sb = t.c.stats(&b);
    assert_eq!((sb.fights, sb.wins, sb.losses), (3, 0, 3));
    assert_eq!(t.c.count(), 3);
    let l = t.c.list(&0, &2);
    assert_eq!(l.len(), 2);
    assert_eq!(l.get(0).unwrap().id, 3);
    assert_eq!(t.c.list(&2, &10).get(0).unwrap().id, 1);
}

#[test]
fn a_long_fight_reads_only_its_two_boundaries() {
    let t = setup();
    let (a, b) = (t.k.player(10), t.k.player(10));
    let id = t.c.open(&a, &side(&t, "ETH", true), &Some(side(&t, "ETH", false)), &XLM, &START, &12, &None);
    t.c.join(&id, &b, &side(&t, "ETH", false));
    t.k.push(300, &crypto(1.0, 3_000.0, 1.0, 1.0), &FXP);
    // A big spike in the middle does not matter; only start and end count.
    t.k.push(1_800, &crypto(1.0, 4_000.0, 1.0, 1.0), &FXP);
    t.k.push(300 + 3_600, &crypto(1.0, 2_999.0, 1.0, 1.0), &FXP);
    t.k.at(START + 3_600);
    assert_eq!(t.c.settle(&id).winner, Some(b));
}
