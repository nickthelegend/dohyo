extern crate std;
use super::*;
use soroban_sdk::{testutils::Events as _, Env};
use std::vec::Vec as StdVec;

include!("../../shared/testkit.rs");

/// Lathra's deployed beacon, fetched from testnet (CDZBPWVZ…U3ZD7, wasm 33dabd73…).
mod lathra {
    soroban_sdk::contractimport!(file = "../fixtures/lathra_beacon.wasm");
}

/// Real drand quicknet rounds for the draw rounds of starts T0+300, +600, +900.
struct Draw {
    start_ts: u64,
    round: u64,
    sig: [u8; 96],
    randomness: [u8; 32],
}

fn hex(s: &str) -> StdVec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn draws() -> StdVec<Draw> {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/drand-quicknet.json")).unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    v["rounds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| Draw {
            start_ts: r["start_ts"].as_u64().unwrap(),
            round: r["round"].as_u64().unwrap(),
            sig: hex(r["signature_uncompressed"].as_str().unwrap()).try_into().unwrap(),
            randomness: hex(r["randomness"].as_str().unwrap()).try_into().unwrap(),
        })
        .collect()
}

struct T {
    k: Kit,
    c: RoyaleContractClient<'static>,
    id: Address,
    beacon: lathra::Client<'static>,
}

fn setup_with(feeds: soroban_sdk::Vec<Address>, k: Kit) -> T {
    let beacon_id = k.env.register(lathra::WASM, ());
    let id = k.env.register(RoyaleContract, (k.xlm.clone(), feeds, beacon_id.clone(), 1u64));
    let c = RoyaleContractClient::new(&k.env, &id);
    let beacon = lathra::Client::new(&k.env, &beacon_id);
    T { k, c, id, beacon }
}

fn setup() -> T {
    let k = Kit::new();
    let f = k.feeds();
    setup_with(f, k)
}

/// Pool: BTC, ETH, XLM, SOL, EUR, XAU.
fn pool(t: &T) -> soroban_sdk::Vec<Market> {
    let mut v = soroban_sdk::Vec::new(&t.k.env);
    for s in CRYPTO.iter().chain(FX.iter()) {
        v.push_back(t.k.market(s));
    }
    v
}

fn sig(t: &T, d: &Draw) -> Option<BytesN<96>> {
    Some(BytesN::from_array(&t.k.env, &d.sig))
}

/// Publishes prices for all six pool assets at T0 + offset (crypto, then fx).
fn prices(t: &T, offset: i64, p: [f64; 6]) {
    t.k.push(offset, &[Some(usd(p[0])), Some(usd(p[1])), Some(usd(p[2])), Some(usd(p[3]))], &[Some(usd(p[4])), Some(usd(p[5]))]);
}

const BASE: [f64; 6] = [45_000.0, 3_000.0, 0.12, 140.0, 1.07, 3_670.0];

fn slot_of(r: &Royale, who: &Address) -> u32 {
    r.entries.iter().find(|e| e.player == *who).unwrap().slot
}

#[test]
fn a_three_player_royale_deals_by_drand_knocks_out_and_pays_the_last_one_standing() {
    let t = setup();
    let d = &draws()[0];
    let (a, b, c) = (t.k.player(10), t.k.player(10), t.k.player(10));
    // a picks BTC (slot 0); b and c leave it to the draw.
    let id = t.c.create(&a, &(2 * XLM), &d.start_ts, &3, &pool(&t), &Some(0));
    let r = t.c.get(&id);
    assert_eq!(r.draw_round, d.round);
    assert_eq!(t.beacon.get_commitment(&r.commit_id).round, d.round);
    t.c.join(&id, &b, &None);
    t.c.join(&id, &c, &None);
    assert_eq!(t.k.balance(&t.id), 6 * XLM);
    t.k.at(d.start_ts + 6);
    let r = t.c.start(&id, &sig(&t, d));
    assert_eq!(r.status, Status::Live);
    // The seed is the beacon's output for this commitment: sha256(drand randomness || id || tag).
    let mut pre = Bytes::from_array(&t.k.env, &d.randomness);
    pre.extend_from_array(&r.commit_id.to_be_bytes());
    pre.extend_from_array(&t.beacon.get_commitment(&r.commit_id).tag.to_array());
    assert_eq!(r.seed, t.k.env.crypto().sha256(&pre).to_bytes());
    // Every player holds a distinct asset; a kept the pick.
    let slots: StdVec<u32> = r.entries.iter().map(|e| e.slot).collect();
    assert_eq!(slots[0], 0);
    assert!(slots.iter().all(|s| *s < 6) && slots[1] != slots[2] && slots[1] != 0 && slots[2] != 0);
    // Make a's asset (BTC) worst in round 1, then the dealt pair fights round 2.
    let (sb, sc) = (slot_of(&r, &b) as usize, slot_of(&r, &c) as usize);
    let start = d.start_ts as i64 - T0 as i64;
    prices(&t, start, BASE);
    let mut p1 = BASE;
    p1[0] *= 0.98;
    p1[sb] *= 1.01;
    p1[sc] *= 1.005;
    prices(&t, start + 300, p1);
    t.k.at(d.start_ts + 300);
    let r = t.c.advance(&id);
    let ea = r.entries.get(0).unwrap();
    assert_eq!((ea.out_round, ea.place), (1, 3));
    assert_eq!(r.status, Status::Live);
    let mut p2 = p1;
    p2[sb] = BASE[sb] * 0.999; // b falls below its start
    p2[sc] = BASE[sc] * 1.002;
    prices(&t, start + 600, p2);
    t.k.at(d.start_ts + 600);
    let r = t.c.advance(&id);
    assert_eq!(r.status, Status::Finished);
    assert_eq!(r.winner, Some(c.clone()));
    assert_eq!(t.k.balance(&c), 8 * XLM + 6 * XLM);
    assert_eq!(t.k.balance(&t.id), 0);
    assert_eq!(t.c.stats(&c).wins, 1);
    assert_eq!(t.c.stats(&a).played, 1);
    assert_eq!(t.c.try_advance(&id), Err(Ok(Error::NotLive)));
}

#[test]
fn start_needs_the_committed_drand_round_and_refuses_any_other() {
    let t = setup();
    let ds = draws();
    let d = &ds[0];
    let (a, b) = (t.k.player(5), t.k.player(5));
    let id = t.c.create(&a, &XLM, &d.start_ts, &2, &pool(&t), &None);
    t.c.join(&id, &b, &None);
    t.k.at(d.start_ts - 1);
    assert_eq!(t.c.try_start(&id, &sig(&t, d)), Err(Ok(Error::TooEarly)));
    t.k.at(d.start_ts + 6);
    assert_eq!(t.c.try_start(&id, &None), Err(Ok(Error::DrawPending)));
    // drand's signature for a different round fails the beacon's pairing check.
    assert_eq!(t.c.try_start(&id, &sig(&t, &ds[1])), Err(Ok(Error::DrawPending)));
    t.c.start(&id, &sig(&t, d));
    assert_eq!(t.c.try_start(&id, &sig(&t, d)), Err(Ok(Error::NotOpen)));
}

#[test]
fn a_draw_revealed_by_someone_else_on_the_beacon_still_starts_the_royale() {
    let t = setup();
    let d = &draws()[1];
    let (a, b) = (t.k.player(5), t.k.player(5));
    let id = t.c.create(&a, &XLM, &d.start_ts, &2, &pool(&t), &None);
    t.c.join(&id, &b, &None);
    t.k.at(d.start_ts + 6);
    let out = t.beacon.reveal(&t.c.get(&id).commit_id, &sig(&t, d));
    let r = t.c.start(&id, &None);
    assert_eq!(r.seed, out);
}

#[test]
fn the_draw_round_is_always_unpublished_when_the_royale_is_created() {
    let t = setup();
    let d = &draws()[2];
    let a = t.k.player(5);
    t.k.at(d.start_ts - JOIN_LEAD);
    let id = t.c.create(&a, &XLM, &d.start_ts, &2, &pool(&t), &None);
    let r = t.c.get(&id);
    let published_at = DRAND_GENESIS + (r.draw_round - 1) * DRAND_PERIOD;
    assert_eq!(published_at, d.start_ts + 6);
    assert!(published_at > t.k.env.ledger().timestamp() + JOIN_LEAD);
    // And nobody joins after the start boundary, 6 s before drand publishes it.
    t.k.at(d.start_ts);
    assert_eq!(t.c.try_join(&id, &t.k.player(5), &None), Err(Ok(Error::LateJoin)));
}

#[test]
fn nobody_hosts_or_picks_later_than_four_minutes_before_the_bell() {
    let t = setup();
    let start = draws()[2].start_ts;
    let a = t.k.player(10);
    let host = |max: u32| t.c.create(&a, &XLM, &start, &max, &pool(&t), &Some(0));
    let (open, alone) = (host(4), host(4));
    for (left, pick) in [(241, 1), (240, 2)] {
        t.k.at(start - left);
        host(2);
        t.c.join(&open, &t.k.player(5), &Some(pick));
    }
    let late = t.k.player(5);
    for left in [239, 60, 1] {
        t.k.at(start - left);
        assert_eq!(t.c.try_create(&a, &XLM, &start, &2, &pool(&t), &None), Err(Ok(Error::BellTooClose)));
        assert_eq!(t.c.try_join(&open, &late, &Some(3)), Err(Ok(Error::BellTooClose)));
        assert_eq!(t.c.try_join(&open, &late, &None), Err(Ok(Error::BellTooClose)));
    }
    assert_eq!((t.k.balance(&a), t.k.balance(&late)), (6 * XLM, 5 * XLM));
    // Nobody came, and the host still gets the stake back before the bell.
    t.c.cancel(&alone);
    assert_eq!(t.k.balance(&a), 7 * XLM);
}

#[test]
fn a_new_contract_carries_on_above_the_numbers_of_the_one_before() {
    let k = Kit::new();
    let beacon_id = k.env.register(lathra::WASM, ());
    let id = k.env.register(RoyaleContract, (k.xlm.clone(), k.feeds(), beacon_id.clone(), 1_000u64));
    let t = T { c: RoyaleContractClient::new(&k.env, &id), beacon: lathra::Client::new(&k.env, &beacon_id), id, k };
    assert_eq!((t.c.first_id(), t.c.list(&0, &20).len()), (1_000, 0));
    let a = t.k.player(5);
    let start = draws()[0].start_ts;
    for n in 1_000..1_002u64 {
        assert_eq!(t.c.create(&a, &XLM, &start, &2, &pool(&t), &None), n);
    }
    let ids: StdVec<u64> = t.c.list(&0, &20).iter().map(|r| r.id).collect();
    assert_eq!(ids, [1_001, 1_000]);
    assert_eq!(t.c.try_get(&999), Err(Ok(Error::NotFound)));
}

#[test]
fn an_exact_tie_for_last_is_broken_by_drand() {
    let t = setup();
    let d = &draws()[0];
    let (a, b, c) = (t.k.player(5), t.k.player(5), t.k.player(5));
    // BTC, ETH, XLM picked; BTC and ETH both fall exactly 1%.
    let id = t.c.create(&a, &XLM, &d.start_ts, &3, &pool(&t), &Some(0));
    t.c.join(&id, &b, &Some(1));
    t.c.join(&id, &c, &Some(2));
    t.k.at(d.start_ts + 6);
    let r = t.c.start(&id, &sig(&t, d));
    let start = d.start_ts as i64 - T0 as i64;
    prices(&t, start, BASE);
    let mut p1 = BASE;
    p1[0] *= 0.99;
    p1[1] *= 0.99;
    prices(&t, start + 300, p1);
    t.k.at(d.start_ts + 300);
    let r2 = t.c.advance(&id);
    // Same formula as the contract: sha256(seed || 1 || round_be) % ties.
    let mut b2 = Bytes::from_array(&t.k.env, &r.seed.to_array());
    b2.push_back(1);
    b2.extend_from_array(&1u32.to_be_bytes());
    let h = t.k.env.crypto().sha256(&b2).to_array();
    let pick = u32::from_be_bytes([h[0], h[1], h[2], h[3]]) % 2;
    let out: StdVec<u32> = r2.entries.iter().map(|e| e.out_round).collect();
    assert_eq!(out[pick as usize], 1);
    assert_eq!(out[1 - pick as usize], 0);
    assert_eq!(out[2], 0);
    let ko = t.k.env.events().all().filter_by_contract(&t.id);
    assert!(!ko.events().is_empty());
}

#[test]
fn a_stale_oracle_holds_the_knockout_then_voids_and_refunds() {
    let t = setup();
    let d = &draws()[0];
    let (a, b) = (t.k.player(5), t.k.player(5));
    let id = t.c.create(&a, &(2 * XLM), &d.start_ts, &2, &pool(&t), &Some(2));
    t.c.join(&id, &b, &Some(3));
    t.k.at(d.start_ts + 6);
    t.c.start(&id, &sig(&t, d));
    let start = d.start_ts as i64 - T0 as i64;
    prices(&t, start, BASE);
    // Round 1 skips SOL.
    t.k.push(start + 300, &[Some(usd(1.0)), Some(usd(1.0)), Some(usd(0.13)), None], &[None, None]);
    t.k.at(d.start_ts + 300);
    assert_eq!(t.c.try_advance(&id), Err(Ok(Error::OraclePending)));
    t.k.at(d.start_ts + 300 + STALE_GRACE);
    let r = t.c.advance(&id);
    assert_eq!(r.status, Status::Void);
    assert_eq!(t.k.balance(&a), 5 * XLM);
    assert_eq!(t.k.balance(&b), 5 * XLM);
}

#[test]
fn join_rules() {
    let t = setup();
    let d = &draws()[0];
    let (a, b, c, e) = (t.k.player(5), t.k.player(5), t.k.player(5), t.k.player(5));
    let id = t.c.create(&a, &XLM, &d.start_ts, &3, &pool(&t), &Some(4));
    assert_eq!(t.c.try_join(&id, &a, &None), Err(Ok(Error::AlreadyIn)));
    assert_eq!(t.c.try_join(&id, &b, &Some(4)), Err(Ok(Error::PickTaken)));
    assert_eq!(t.c.try_join(&id, &b, &Some(6)), Err(Ok(Error::PickTaken)));
    t.c.join(&id, &b, &Some(5));
    t.c.join(&id, &c, &None);
    assert_eq!(t.c.try_join(&id, &e, &None), Err(Ok(Error::Full)));
    let id2 = t.c.create(&a, &XLM, &d.start_ts, &4, &pool(&t), &None);
    t.k.at(d.start_ts);
    assert_eq!(t.c.try_join(&id2, &e, &None), Err(Ok(Error::LateJoin)));
}

#[test]
fn create_validates_its_inputs() {
    let t = setup();
    let d = &draws()[0];
    let a = t.k.player(5);
    let p = pool(&t);
    assert_eq!(t.c.try_create(&a, &(MIN_STAKE - 1), &d.start_ts, &2, &p, &None), Err(Ok(Error::StakeTooSmall)));
    assert_eq!(t.c.try_create(&a, &XLM, &(d.start_ts + 1), &2, &p, &None), Err(Ok(Error::BadStart)));
    assert_eq!(t.c.try_create(&a, &XLM, &d.start_ts, &1, &p, &None), Err(Ok(Error::BadSize)));
    assert_eq!(t.c.try_create(&a, &XLM, &d.start_ts, &7, &p, &None), Err(Ok(Error::BadSize)));
    let mut dup = p.clone();
    dup.push_back(t.k.market("BTC"));
    assert_eq!(t.c.try_create(&a, &XLM, &d.start_ts, &2, &dup, &None), Err(Ok(Error::DuplicateMarket)));
    let mut bad = p.clone();
    bad.set(0, Market { feed: 0, symbol: Symbol::new(&t.k.env, "DOGE") });
    assert_eq!(t.c.try_create(&a, &XLM, &d.start_ts, &2, &bad, &None), Err(Ok(Error::UnknownMarket)));
    assert_eq!(t.c.try_create(&a, &XLM, &d.start_ts, &2, &p, &Some(6)), Err(Ok(Error::PickTaken)));
    assert_eq!(t.k.balance(&a), 5 * XLM);
}

#[test]
fn a_lone_creator_is_refunded_at_the_start_or_can_cancel() {
    let t = setup();
    let d = &draws()[0];
    let a = t.k.player(5);
    let id = t.c.create(&a, &XLM, &d.start_ts, &4, &pool(&t), &None);
    let id2 = t.c.create(&a, &XLM, &d.start_ts, &4, &pool(&t), &None);
    t.c.cancel(&id2);
    assert_eq!(t.c.get(&id2).status, Status::Cancelled);
    t.k.at(d.start_ts + 6);
    let r = t.c.start(&id, &None);
    assert_eq!(r.status, Status::Cancelled);
    assert_eq!(t.k.balance(&a), 5 * XLM);
    let id3 = t.c.create(&a, &XLM, &(d.start_ts + 300), &4, &pool(&t), &None);
    t.c.join(&id3, &t.k.player(5), &None);
    assert_eq!(t.c.try_cancel(&id3), Err(Ok(Error::NotOpen)));
}

#[test]
fn advance_waits_for_each_boundary() {
    let t = setup();
    let d = &draws()[0];
    let (a, b) = (t.k.player(5), t.k.player(5));
    let id = t.c.create(&a, &XLM, &d.start_ts, &2, &pool(&t), &None);
    assert_eq!(t.c.try_advance(&id), Err(Ok(Error::NotLive)));
    t.c.join(&id, &b, &None);
    t.k.at(d.start_ts + 6);
    t.c.start(&id, &sig(&t, d));
    assert_eq!(t.c.try_advance(&id), Err(Ok(Error::TooEarly)));
    t.k.at(d.start_ts + 299);
    assert_eq!(t.c.try_advance(&id), Err(Ok(Error::TooEarly)));
}

#[test]
fn sixteen_players_run_fifteen_knockouts_to_one_winner() {
    // A third Reflector instance (the real wasm) with 16 assets.
    let k = Kit::new();
    let syms = ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "B0", "B1", "B2", "B3", "B4", "B5"];
    let big = {
        let id = k.env.register(reflector::WASM, ());
        let mut assets = vec![&k.env];
        for s in syms.iter() {
            assets.push_back(reflector::Asset::Other(Symbol::new(&k.env, s)));
        }
        reflector::Client::new(&k.env, &id).config(&reflector::ConfigData {
            admin: Address::generate(&k.env),
            assets,
            base_asset: reflector::Asset::Other(Symbol::new(&k.env, "USD")),
            cache_size: 0,
            decimals: 14,
            fee_config: reflector::FeeConfig::None,
            history_retention_period: 86_400_000,
            resolution: 300_000,
        });
        id
    };
    let mut feeds = k.feeds();
    feeds.push_back(big.clone());
    let t = setup_with(feeds, k);
    let d = &draws()[0];
    let ones: StdVec<Option<i128>> = (0..16).map(|_| Some(usd(100.0))).collect();
    t.k.push_at(&big, T0, &ones);
    let mut p = soroban_sdk::Vec::new(&t.k.env);
    for s in syms.iter() {
        p.push_back(Market { feed: 2, symbol: Symbol::new(&t.k.env, s) });
    }
    let players: StdVec<Address> = (0..16).map(|_| t.k.player(3)).collect();
    let id = t.c.create(&players[0], &XLM, &d.start_ts, &16, &p, &None);
    for pl in players.iter().skip(1) {
        t.c.join(&id, pl, &None);
    }
    t.k.at(d.start_ts + 6);
    let r = t.c.start(&id, &sig(&t, d));
    let mut seen = [false; 16];
    for e in r.entries.iter() {
        assert!(!seen[e.slot as usize]);
        seen[e.slot as usize] = true;
    }
    // Asset i moves by +i% each round, so slot 0 goes first and slot 15 wins.
    t.k.push_at(&big, d.start_ts, &ones);
    for k in 1..=15u32 {
        let ts = d.start_ts + 300 * k as u64;
        let ps: StdVec<Option<i128>> = (0..16).map(|i| Some(usd(100.0 + (i * k) as f64))).collect();
        t.k.push_at(&big, ts, &ps);
        t.k.at(ts);
        t.c.advance(&id);
    }
    let r = t.c.get(&id);
    assert_eq!(r.status, Status::Finished);
    let w = r.entries.iter().find(|e| e.place == 1).unwrap();
    assert_eq!(w.slot, 15);
    assert_eq!(t.k.balance(&w.player), 2 * XLM + 16 * XLM);
    let places: StdVec<u32> = r.entries.iter().map(|e| e.place).collect();
    for pl in 1..=16u32 {
        assert_eq!(places.iter().filter(|x| **x == pl).count(), 1);
    }
}
