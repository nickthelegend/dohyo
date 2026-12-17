// Shared by the Agon contracts with `include!`: the SEP-40 interface exactly as
// Reflector v7 declares it (checked live on testnet, Dec 17 2026) and the
// price/score maths every mode uses.

/// SEP-40 asset, as Reflector declares it.
#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OracleAsset {
    Stellar(soroban_sdk::Address),
    Other(soroban_sdk::Symbol),
}

/// SEP-40 price record, as Reflector declares it.
#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contractclient(name = "OracleClient")]
pub trait Sep40 {
    fn price(env: soroban_sdk::Env, asset: OracleAsset, timestamp: u64) -> Option<PriceData>;
    fn lastprice(env: soroban_sdk::Env, asset: OracleAsset) -> Option<PriceData>;
}

/// A tradable symbol on one of the feeds pinned at deploy time.
/// `feed` indexes the contract's feed list (0 = Reflector CEX/DEX, 1 = Reflector FX + gold).
#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub feed: u32,
    pub symbol: soroban_sdk::Symbol,
}

/// Reflector's testnet resolution: one price per 300 s boundary.
pub const RESOLUTION: u64 = 300;
/// Score scale: a score of 1_000_000_000 is a +100% move.
pub const SCORE_SCALE: i128 = 1_000_000_000;
/// If the oracle has still not published a boundary price this long after it
/// was due, the fight is void and every stake is refunded.
pub const STALE_GRACE: u64 = 3_600;

pub fn feed_of(feeds: &soroban_sdk::Vec<soroban_sdk::Address>, m: &Market) -> Option<soroban_sdk::Address> {
    feeds.get(m.feed)
}

/// The price of `m` recorded at exactly `ts` (a 300 s boundary), or None if the
/// oracle has not published it. A record for any other timestamp is refused,
/// so a missed update can never be filled with an older price.
pub fn price_at(env: &soroban_sdk::Env, feeds: &soroban_sdk::Vec<soroban_sdk::Address>, m: &Market, ts: u64) -> Option<i128> {
    let feed = feed_of(feeds, m)?;
    let rec = OracleClient::new(env, &feed).price(&OracleAsset::Other(m.symbol.clone()), &ts)?;
    if rec.timestamp != ts || rec.price <= 0 {
        return None;
    }
    Some(rec.price)
}

/// True if the feed currently lists the symbol (it has a last price).
pub fn market_is_live(env: &soroban_sdk::Env, feeds: &soroban_sdk::Vec<soroban_sdk::Address>, m: &Market) -> bool {
    match feed_of(feeds, m) {
        Some(feed) => OracleClient::new(env, &feed)
            .lastprice(&OracleAsset::Other(m.symbol.clone()))
            .map(|p| p.price > 0)
            .unwrap_or(false),
        None => false,
    }
}

/// Relative move from `start` to `end`, scaled by SCORE_SCALE, signed by direction.
pub fn score(start: i128, end: i128, up: bool) -> i128 {
    let change = (end - start) * SCORE_SCALE / start;
    if up {
        change
    } else {
        -change
    }
}

