// Read-only mirrors of the Clash and Royale records, shared with `include!` by the contracts that score or
// display results. Field names and types match `contracts/clash` and `contracts/royale` exactly: a contract
// call decodes a struct only if every field matches, so a drift fails loudly instead of scoring wrong.

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub feed: u32,
    pub symbol: soroban_sdk::Symbol,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Side {
    pub market: Market,
    pub up: bool,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ClashStatus {
    Open,
    Matched,
    Settled,
    Refunded,
    Cancelled,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Clash {
    pub id: u64,
    pub creator: soroban_sdk::Address,
    pub a: Side,
    pub b: Side,
    pub b_open: bool,
    pub invited: Option<soroban_sdk::Address>,
    pub joiner: Option<soroban_sdk::Address>,
    pub stake: i128,
    pub start_ts: u64,
    pub rounds: u32,
    pub created_at: u64,
    pub status: ClashStatus,
    pub a_start: i128,
    pub a_end: i128,
    pub b_start: i128,
    pub b_end: i128,
    pub a_score: i128,
    pub b_score: i128,
    pub winner: Option<soroban_sdk::Address>,
    pub stale: bool,
    pub settled_at: u64,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct ClashStats {
    pub fights: u32,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    pub staked: i128,
    pub returned: i128,
}

#[soroban_sdk::contractclient(name = "ClashClient")]
pub trait ClashReads {
    fn get(env: soroban_sdk::Env, id: u64) -> Clash;
    fn stats(env: soroban_sdk::Env, who: soroban_sdk::Address) -> ClashStats;
}

/// Every Agon fight runs between two 300 s oracle boundaries.
pub const BOUNDARY: u64 = 300;
