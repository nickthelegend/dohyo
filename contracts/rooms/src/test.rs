extern crate std;
use super::*;
use soroban_sdk::Env;

include!("../../shared/testkit.rs");

struct T {
    k: Kit,
    c: RoomsContractClient<'static>,
    id: Address,
}

fn setup() -> T {
    let k = Kit::new();
    let id = k.env.register(RoomsContract, (k.xlm.clone(), k.feeds()));
    let c = RoomsContractClient::new(&k.env, &id);
    T { k, c, id }
}

fn name(t: &T, s: &str) -> String {
    String::from_str(&t.k.env, s)
}

/// XLM is CRYPTO[2].
fn xlm_at(t: &T, offset: i64, p: f64) {
    t.k.push(offset, &[Some(usd(45_000.0)), Some(usd(3_000.0)), Some(usd(p)), Some(usd(140.0))], &[Some(usd(1.07)), Some(usd(3_670.0))]);
}

fn funded(t: &T, xlm: i128) -> Address {
    let p = t.k.player(xlm);
    t.c.deposit(&p, &(xlm * XLM));
    p
}

const LOCK: u64 = T0 + 300;

#[test]
fn three_players_split_the_pool_pro_rata() {
    let t = setup();
    let host = t.k.player(1);
    let room = t.c.create_room(&host, &name(&t, "XLM 5-min"), &t.k.market("XLM"), &300);
    let (a, b, c) = (funded(&t, 20), funded(&t, 20), funded(&t, 20));
    assert_eq!(t.k.balance(&t.id), 60 * XLM);
    t.c.bet(&a, &room, &LOCK, &true, &(2 * XLM));
    t.c.bet(&b, &room, &LOCK, &true, &(6 * XLM));
    t.c.bet(&c, &room, &LOCK, &false, &(8 * XLM));
    let r = t.c.round(&room, &LOCK);
    assert_eq!((r.up_pool, r.down_pool, r.bettors.len()), (8 * XLM, 8 * XLM, 3));
    xlm_at(&t, 300, 0.1190);
    xlm_at(&t, 600, 0.1201);
    t.k.at(LOCK + 300);
    let r = t.c.settle(&room, &LOCK);
    assert_eq!((r.status, r.outcome), (RoundStatus::Settled, 1));
    // 16 XLM pool: a staked 2 of 8 on Up -> 4, b 6 of 8 -> 12, c loses 8.
    assert_eq!(t.c.balance(&a), 18 * XLM + 4 * XLM);
    assert_eq!(t.c.balance(&b), 14 * XLM + 12 * XLM);
    assert_eq!(t.c.balance(&c), 12 * XLM);
    assert_eq!(t.c.bet_of(&room, &LOCK, &b).unwrap().payout, 12 * XLM);
    // The room wallet still holds exactly what players are owed.
    assert_eq!(t.k.balance(&t.id), 60 * XLM);
    let board = t.c.leaderboard(&room, &season_of(LOCK), &0, &10);
    assert_eq!(board.len(), 3);
    let sb = board.get(1).unwrap();
    assert_eq!(sb.player, b);
    assert_eq!((sb.stats.rounds, sb.stats.wins, sb.stats.staked, sb.stats.returned), (1, 1, 6 * XLM, 12 * XLM));
    assert_eq!(board.get(2).unwrap().stats.wins, 0);
}

#[test]
fn rounding_dust_goes_to_a_winner_so_the_pool_is_paid_in_full() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "dust"), &t.k.market("XLM"), &300);
    let (a, b, c) = (funded(&t, 10), funded(&t, 10), funded(&t, 10));
    t.c.bet(&a, &room, &LOCK, &false, &3_333_333);
    t.c.bet(&b, &room, &LOCK, &false, &3_333_334);
    t.c.bet(&c, &room, &LOCK, &true, &1_000_001);
    xlm_at(&t, 300, 0.12);
    xlm_at(&t, 600, 0.11);
    t.k.at(LOCK + 300);
    t.c.settle(&room, &LOCK);
    let total = t.c.balance(&a) + t.c.balance(&b) + t.c.balance(&c);
    assert_eq!(total, 30 * XLM);
    assert_eq!(t.k.balance(&t.id), 30 * XLM);
}

#[test]
fn a_flat_price_refunds_everyone() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "flat"), &t.k.market("XLM"), &300);
    let (a, b) = (funded(&t, 5), funded(&t, 5));
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    t.c.bet(&b, &room, &LOCK, &false, &(2 * XLM));
    xlm_at(&t, 300, 0.12);
    xlm_at(&t, 600, 0.12);
    t.k.at(LOCK + 300);
    let r = t.c.settle(&room, &LOCK);
    assert_eq!((r.status, r.outcome), (RoundStatus::Refunded, 0));
    assert_eq!(t.c.balance(&a), 5 * XLM);
    assert_eq!(t.c.balance(&b), 5 * XLM);
}

#[test]
fn a_one_sided_pool_refunds_everyone() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "one side"), &t.k.market("XLM"), &300);
    let (a, b) = (funded(&t, 5), funded(&t, 5));
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    t.c.bet(&b, &room, &LOCK, &true, &XLM);
    xlm_at(&t, 300, 0.12);
    xlm_at(&t, 600, 0.13);
    t.k.at(LOCK + 300);
    let r = t.c.settle(&room, &LOCK);
    assert_eq!(r.status, RoundStatus::Refunded);
    assert_eq!(t.c.balance(&a), 5 * XLM);
}

#[test]
fn bets_close_four_minutes_before_the_lock_boundary() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "late"), &t.k.market("XLM"), &300);
    let a = funded(&t, 5);
    t.k.at(LOCK);
    assert_eq!(t.c.try_bet(&a, &room, &LOCK, &true, &XLM), Err(Ok(Error::RoundLocked)));
    for left in [239, 60, 1] {
        t.k.at(LOCK - left);
        assert_eq!(t.c.try_bet(&a, &room, &LOCK, &true, &XLM), Err(Ok(Error::BellTooClose)));
    }
    assert_eq!(t.c.balance(&a), 5 * XLM);
    t.k.at(LOCK - 241);
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    t.k.at(LOCK - 240);
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    assert_eq!(t.c.try_bet(&a, &room, &(LOCK + 1), &true, &XLM), Err(Ok(Error::BadLock)));
    assert_eq!(t.c.try_bet(&a, &room, &(LOCK + 300 * 4), &true, &XLM), Err(Ok(Error::TooFarAhead)));
    t.c.bet(&a, &room, &(LOCK + 300 * 2), &true, &XLM);
    assert_eq!(t.c.try_bet(&a, &room, &(LOCK + 300 * 3), &true, &XLM), Err(Ok(Error::TooFarAhead)));
}

#[test]
fn one_side_per_round_and_bets_need_a_balance() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "rules"), &t.k.market("BTC"), &900);
    let lock = (T0 / 900 + 1) * 900;
    let a = funded(&t, 3);
    t.c.bet(&a, &room, &lock, &true, &XLM);
    t.c.bet(&a, &room, &lock, &true, &XLM);
    assert_eq!(t.c.bet_of(&room, &lock, &a).unwrap().amount, 2 * XLM);
    assert_eq!(t.c.round(&room, &lock).bettors.len(), 1);
    assert_eq!(t.c.try_bet(&a, &room, &lock, &false, &XLM), Err(Ok(Error::SideLocked)));
    assert_eq!(t.c.try_bet(&a, &room, &lock, &true, &(2 * XLM)), Err(Ok(Error::InsufficientBalance)));
    assert_eq!(t.c.try_bet(&a, &room, &lock, &true, &(MIN_BET - 1)), Err(Ok(Error::BetTooSmall)));
    assert_eq!(t.c.try_bet(&a, &room, &(lock + 300), &true, &XLM), Err(Ok(Error::BadLock)));
}

#[test]
fn settling_early_or_twice_is_refused() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "twice"), &t.k.market("XLM"), &300);
    let (a, b) = (funded(&t, 5), funded(&t, 5));
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    t.c.bet(&b, &room, &LOCK, &false, &XLM);
    xlm_at(&t, 300, 0.12);
    xlm_at(&t, 600, 0.13);
    t.k.at(LOCK + 299);
    assert_eq!(t.c.try_settle(&room, &LOCK), Err(Ok(Error::TooEarly)));
    t.k.at(LOCK + 300);
    t.c.settle(&room, &LOCK);
    assert_eq!(t.c.try_settle(&room, &LOCK), Err(Ok(Error::AlreadySettled)));
    assert_eq!(t.c.balance(&a), 6 * XLM);
    assert_eq!(t.c.try_settle(&room, &(LOCK + 300)), Err(Ok(Error::NoBets)));
}

#[test]
fn a_stale_oracle_waits_then_refunds() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "stale"), &t.k.market("XLM"), &300);
    let (a, b) = (funded(&t, 5), funded(&t, 5));
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    t.c.bet(&b, &room, &LOCK, &false, &XLM);
    xlm_at(&t, 300, 0.12);
    t.k.push(600, &[Some(usd(1.0)), None, None, None], &[None, None]);
    t.k.at(LOCK + 300);
    assert_eq!(t.c.try_settle(&room, &LOCK), Err(Ok(Error::OraclePending)));
    t.k.at(LOCK + 300 + STALE_GRACE);
    let r = t.c.settle(&room, &LOCK);
    assert!(r.stale);
    assert_eq!(r.status, RoundStatus::Refunded);
    assert_eq!(t.c.balance(&b), 5 * XLM);
}

#[test]
fn withdraw_pays_only_the_player_and_only_what_they_have() {
    let t = setup();
    let a = funded(&t, 5);
    assert_eq!(t.k.balance(&a), 0);
    assert_eq!(t.c.try_withdraw(&a, &(6 * XLM)), Err(Ok(Error::InsufficientBalance)));
    assert_eq!(t.c.try_withdraw(&a, &0), Err(Ok(Error::BadAmount)));
    t.c.withdraw(&a, &(2 * XLM));
    assert_eq!(t.k.env.auths()[0].0, a);
    assert_eq!(t.k.balance(&a), 2 * XLM);
    assert_eq!(t.c.balance(&a), 3 * XLM);
    assert_eq!(t.c.try_deposit(&a, &-1), Err(Ok(Error::BadAmount)));
}

#[test]
fn a_bet_moves_no_tokens_so_a_room_scoped_key_can_sign_it() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "scope"), &t.k.market("XLM"), &300);
    let a = funded(&t, 5);
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    let auths = t.k.env.auths();
    assert_eq!(auths.len(), 1);
    // The only authorized invocation is rooms.bet itself: no token sub-call.
    assert!(auths[0].1.sub_invocations.is_empty());
    assert_eq!(t.k.balance(&t.id), 5 * XLM);
}

#[test]
fn room_validation_and_listing() {
    let t = setup();
    let h = t.k.player(1);
    assert_eq!(t.c.try_create_room(&h, &name(&t, "x"), &t.k.market("XLM"), &60), Err(Ok(Error::BadPeriod)));
    assert_eq!(t.c.try_create_room(&h, &name(&t, ""), &t.k.market("XLM"), &300), Err(Ok(Error::BadName)));
    let doge = Market { feed: 0, symbol: Symbol::new(&t.k.env, "DOGE") };
    assert_eq!(t.c.try_create_room(&h, &name(&t, "doge"), &doge, &300), Err(Ok(Error::UnknownMarket)));
    t.c.create_room(&h, &name(&t, "gold hour"), &t.k.market("XAU"), &3_600);
    t.c.create_room(&h, &name(&t, "btc 15"), &t.k.market("BTC"), &900);
    let l = t.c.rooms(&0, &10);
    assert_eq!(l.len(), 2);
    assert_eq!(l.get(0).unwrap().name, name(&t, "btc 15"));
    assert_eq!(t.c.try_bet(&h, &99, &LOCK, &true, &XLM), Err(Ok(Error::RoomNotFound)));
}

#[test]
fn a_full_round_refuses_new_bettors() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "full"), &t.k.market("XLM"), &300);
    for i in 0..MAX_BETTORS {
        let p = funded(&t, 1);
        t.c.bet(&p, &room, &LOCK, &(i % 2 == 0), &MIN_BET);
    }
    let late = funded(&t, 1);
    assert_eq!(t.c.try_bet(&late, &room, &LOCK, &true, &MIN_BET), Err(Ok(Error::RoundFull)));
    xlm_at(&t, 300, 0.12);
    xlm_at(&t, 600, 0.121);
    t.k.at(LOCK + 300);
    let r = t.c.settle(&room, &LOCK);
    assert_eq!(r.outcome, 1);
    assert_eq!(t.k.balance(&t.id), (MAX_BETTORS as i128 + 1) * XLM);
}

#[test]
fn seasons_keep_separate_leaderboards() {
    let t = setup();
    let room = t.c.create_room(&t.k.player(1), &name(&t, "seasons"), &t.k.market("XLM"), &300);
    let (a, b) = (funded(&t, 5), funded(&t, 5));
    t.c.bet(&a, &room, &LOCK, &true, &XLM);
    t.c.bet(&b, &room, &LOCK, &false, &XLM);
    xlm_at(&t, 300, 0.12);
    xlm_at(&t, 600, 0.13);
    t.k.at(LOCK + 300);
    t.c.settle(&room, &LOCK);
    assert_eq!(t.c.leaderboard(&room, &season_of(LOCK), &0, &50).len(), 2);
    assert_eq!(t.c.leaderboard(&room, &(season_of(LOCK) + 1), &0, &50).len(), 0);
    assert_eq!(t.c.leaderboard(&room, &season_of(LOCK), &1, &50).len(), 1);
    assert_eq!(t.c.stats(&room, &season_of(LOCK), &a).wins, 1);
}
