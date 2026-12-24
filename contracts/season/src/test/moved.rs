//! The move to new Clash, Rooms, Royale and Season contracts. The ones before are the WASM that runs on testnet
//! (deployments/testnet.json, `wasmHash`), not a build of older code.
use super::*;
use agon_rooms::{RoomsContract, RoomsContractClient};

mod clash_v1 {
    soroban_sdk::contractimport!(file = "../fixtures/clash_v1.wasm");
}
mod rooms_v1 {
    soroban_sdk::contractimport!(file = "../fixtures/rooms_v1.wasm");
}
mod royale_v1 {
    soroban_sdk::contractimport!(file = "../fixtures/royale_v1.wasm");
}
mod season_v1 {
    soroban_sdk::contractimport!(file = "../fixtures/season_v1.wasm");
}

/// The first number of the new contracts.
const FIRST: u64 = 1_000;

struct Old {
    clash: clash_v1::Client<'static>,
    rooms: rooms_v1::Client<'static>,
    royale: royale_v1::Client<'static>,
    season: season_v1::Client<'static>,
}

fn old(k: &Kit, beacon: &Address) -> Old {
    let e = &k.env;
    let clash = e.register(clash_v1::WASM, (k.xlm.clone(), k.feeds()));
    let rooms = e.register(rooms_v1::WASM, (k.xlm.clone(), k.feeds()));
    let royale = e.register(royale_v1::WASM, (k.xlm.clone(), k.feeds(), beacon.clone()));
    let season = e.register(season_v1::WASM, (k.xlm.clone(), clash.clone(), royale.clone(), WEEK));
    Old {
        clash: clash_v1::Client::new(e, &clash),
        rooms: rooms_v1::Client::new(e, &rooms),
        royale: royale_v1::Client::new(e, &royale),
        season: season_v1::Client::new(e, &season),
    }
}

/// New contracts on the same prices and beacon, which take over from `first_season` on.
fn moved(k: Kit, o: &Old, beacon: &Address, first_season: u64) -> (T, RoomsContractClient<'static>) {
    let e = &k.env;
    let clash = e.register(ClashContract, (k.xlm.clone(), k.feeds(), FIRST));
    let royale = e.register(RoyaleContract, (k.xlm.clone(), k.feeds(), beacon.clone(), FIRST));
    let rooms = RoomsContractClient::new(e, &e.register(RoomsContract, (k.xlm.clone(), k.feeds())));
    let before = Before {
        clash: o.clash.address.clone(),
        royale: o.royale.address.clone(),
        first_clash: FIRST,
        first_royale: FIRST,
        first_season,
    };
    let id = e.register(SeasonContract, (k.xlm.clone(), clash.clone(), royale.clone(), WEEK, Some(before)));
    let t = T {
        clash: ClashContractClient::new(e, &clash),
        royale: RoyaleContractClient::new(e, &royale),
        s: SeasonContractClient::new(e, &id),
        id,
        now: T0 / WEEK,
        k,
    };
    (t, rooms)
}

/// One round of both feeds in which every coin stands at `x` times its first price, BTC a little ahead.
fn round(k: &Kit, ts: u64, x: f64) {
    let p = [45_000.0 * x * x, 3_000.0 * x, 0.12 * x, 140.0 * x];
    k.push((ts - T0) as i64, &p.map(|v| Some(usd(v))), &FXP);
}

#[test]
fn a_fight_a_round_and_a_royale_finish_on_the_old_contracts_beside_new_ones_and_one_season_scores_them_all() {
    let k = Kit::new();
    let e = k.env.clone();
    let beacon = e.register(lathra::WASM, ());
    let o = old(&k, &beacon);
    let (a, b) = (k.player(100), k.player(100));
    let (first, draw_1) = drand(&e, 0);
    let (second, draw_2) = drand(&e, 1);
    assert_eq!((first, second), (START, START + 300));
    let up = |yes: bool| clash_v1::Side { market: clash_v1::Market { feed: 0, symbol: Symbol::new(&e, "XLM") }, up: yes };
    let two = [("BTC", 0u32), ("ETH", 0u32)];
    let name = String::from_str(&e, "XLM 5-min");

    // On the old contracts, before the move: a backs up and BTC everywhere.
    let fight = o.clash.open(&a, &up(true), &Some(up(false)), &XLM, &first, &1, &None);
    o.clash.join(&fight, &b, &up(false));
    let room = o.rooms.create_room(&a, &name, &rooms_v1::Market { feed: 0, symbol: Symbol::new(&e, "XLM") }, &300);
    for (who, yes) in [(&a, true), (&b, false)] {
        o.rooms.deposit(who, &(10 * XLM));
        o.rooms.bet(who, &room, &first, &yes, &(2 * XLM));
    }
    let mut pool = soroban_sdk::Vec::new(&e);
    for (s, feed) in two {
        pool.push_back(royale_v1::Market { feed, symbol: Symbol::new(&e, s) });
    }
    let knock = o.royale.create(&a, &XLM, &first, &2, &pool, &Some(0));
    o.royale.join(&knock, &b, &Some(1));

    // The move, while all three run. On the new contracts b backs up and BTC.
    let (t, rooms) = moved(k, &o, &beacon, T0 / WEEK);
    let new_fight = t.open(&b, &a, XLM, second);
    assert_eq!((fight, new_fight), (1, FIRST));
    let xlm = t.k.market("XLM");
    let market = agon_rooms::Market { feed: xlm.feed, symbol: xlm.symbol };
    assert_eq!(rooms.create_room(&a, &name, &market, &300), room, "a room keeps its number");
    for (who, yes) in [(&b, true), (&a, false)] {
        rooms.deposit(who, &(10 * XLM));
        rooms.bet(who, &room, &second, &yes, &(2 * XLM));
    }
    let mut pool = soroban_sdk::Vec::new(&e);
    for (s, feed) in two {
        pool.push_back(agon_royale::Market { feed, symbol: Symbol::new(&e, s) });
    }
    let new_knock = t.royale.create(&b, &XLM, &second, &2, &pool, &Some(0));
    t.royale.join(&new_knock, &a, &Some(1));
    assert_eq!((knock, new_knock), (1, FIRST));

    // Prices rise all the way, and both sets settle on them.
    for (i, x) in [1.0, 1.01, 1.02].iter().enumerate() {
        round(&t.k, first + 300 * i as u64, *x);
    }
    t.k.at(first + 300);
    o.royale.start(&knock, &Some(draw_1));
    o.royale.advance(&knock);
    o.clash.settle(&fight);
    o.rooms.settle(&room, &first);
    t.k.at(second + 300);
    t.royale.start(&new_knock, &Some(draw_2));
    t.royale.advance(&new_knock);
    t.clash.settle(&new_fight);
    rooms.settle(&room, &second);

    // One season scores all four, each once. The numbers in between belong to nobody.
    for id in [fight, new_fight] {
        assert!(t.s.record_clash(&id));
        assert_eq!(t.s.try_record_clash(&id), Err(Ok(Error::AlreadyRecorded)));
    }
    for id in [knock, new_knock] {
        assert!(t.s.record_royale(&id));
    }
    for id in [fight + 1, FIRST - 1, FIRST + 1] {
        assert_eq!(t.s.try_record_clash(&id), Err(Ok(Error::NoSuchFight)));
        assert_eq!(t.s.try_record_royale(&id), Err(Ok(Error::NoSuchFight)));
    }
    let board = t.s.board(&t.now);
    assert_eq!(board.len(), 2);
    for s in board.iter() {
        assert_eq!((s.points, s.wins, s.losses, s.crowns, s.fights), (WIN + FOUGHT + OUTLAST + FOUGHT, 1, 1, 1, 4));
    }

    // Everybody takes their XLM out of both room wallets, and no contract keeps a stroop.
    for (who, was, is) in [(&a, 12, 8), (&b, 8, 12)] {
        assert_eq!((o.rooms.balance(who), rooms.balance(who)), (was * XLM, is * XLM));
        o.rooms.withdraw(who, &(was * XLM));
        rooms.withdraw(who, &(is * XLM));
        assert_eq!(t.k.balance(who), 100 * XLM);
    }
    for c in [&o.clash.address, &o.rooms.address, &o.royale.address, &t.clash.address, &rooms.address, &t.royale.address] {
        assert_eq!(t.k.balance(c), 0);
    }
}

#[test]
fn weeks_before_the_move_stay_with_the_old_season_which_still_pays() {
    let k = Kit::new();
    let e = k.env.clone();
    let beacon = e.register(lathra::WASM, ());
    let o = old(&k, &beacon);
    let (a, b, fan) = (k.player(10), k.player(10), k.player(100));
    let side = |yes: bool| clash_v1::Side { market: clash_v1::Market { feed: 0, symbol: Symbol::new(&e, "XLM") }, up: yes };
    let id = o.clash.open(&a, &side(true), &None, &XLM, &START, &1, &None);
    o.clash.join(&id, &b, &side(false));
    let (t, _) = moved(k, &o, &beacon, T0 / WEEK + 1);
    t.bell(START, true);
    o.clash.settle(&id);
    assert_eq!(t.s.try_record_clash(&id), Err(Ok(Error::SeasonClosed)));
    assert!(o.season.record_clash(&id));
    o.season.sponsor(&fan, &t.now, &(100 * XLM));
    t.after(t.now);
    assert_eq!(t.s.try_close(&t.now), Err(Ok(Error::SeasonClosed)));
    o.season.close(&t.now);
    assert_eq!((t.k.balance(&a), t.k.balance(&b)), (11 * XLM + 50 * XLM, 9 * XLM + 30 * XLM));
    // What nobody won waits in the old contract, for whoever scores there next.
    assert_eq!(o.season.summary(&(t.now + 1)).pot, 20 * XLM);
    assert_eq!(t.s.before().unwrap().first_season, t.now + 1);
}

#[test]
fn three_fights_a_week_between_two_players_are_counted_across_both_sets() {
    let k = Kit::new();
    let e = k.env.clone();
    let beacon = e.register(lathra::WASM, ());
    let o = old(&k, &beacon);
    let (a, b) = (k.player(100), k.player(100));
    let side = |yes: bool| clash_v1::Side { market: clash_v1::Market { feed: 0, symbol: Symbol::new(&e, "XLM") }, up: yes };
    let before = [(); 2].map(|_| {
        let id = o.clash.open(&a, &side(true), &None, &XLM, &START, &1, &None);
        o.clash.join(&id, &b, &side(false));
        id
    });
    let (t, _) = moved(k, &o, &beacon, T0 / WEEK);
    let after = [t.open(&a, &b, XLM, START), t.open(&a, &b, XLM, START)];
    t.bell(START, true);
    for id in before {
        o.clash.settle(&id);
        assert!(t.s.record_clash(&id));
    }
    for id in after {
        t.clash.settle(&id);
    }
    assert!(t.s.record_clash(&after[0]));
    assert!(!t.s.record_clash(&after[1])); // the fourth, though only the second on these contracts
    let (won, lost) = (t.s.score(&t.now, &a), t.s.score(&t.now, &b));
    assert_eq!((won.fights, won.points, lost.fights, lost.points), (PAIR_CAP, 3 * WIN, PAIR_CAP, 3 * FOUGHT));
}
