// Test harness shared with `include!` by every Agon contract's tests.
// The oracle here is the REAL Reflector v7 wasm, fetched from testnet
// (`stellar contract fetch --id CCYOZJCO…RN63`, sha256 25fc3060…1439),
// configured and fed by a test admin exactly like the live feed.
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Bytes, Symbol,
};

pub mod reflector {
    soroban_sdk::contractimport!(file = "../fixtures/reflector.wasm");
}

/// A 300 s boundary close to the live testnet clock in Dec 2026.
pub const T0: u64 = 1_797_516_000;
pub const CRYPTO: [&str; 4] = ["BTC", "ETH", "XLM", "SOL"];
pub const FX: [&str; 2] = ["EUR", "XAU"];

pub struct Kit {
    pub env: Env,
    pub xlm: Address,
    pub crypto: Address,
    pub fx: Address,
}

impl Kit {
    pub fn new() -> Kit {
        let env = Env::default();
        env.mock_all_auths();
        env.cost_estimate().budget().reset_unlimited();
        env.ledger().set_timestamp(T0 - 600);
        let issuer = Address::generate(&env);
        let xlm = env.register_stellar_asset_contract_v2(issuer).address();
        let crypto = Self::feed(&env, &CRYPTO);
        let fx = Self::feed(&env, &FX);
        let k = Kit { env, xlm, crypto, fx };
        // Every asset has a live price before any fight opens.
        k.push(0, &CRYPTO.map(|_| Some(100_000_000_000_000)), &FX.map(|_| Some(100_000_000_000_000)));
        k
    }

    fn feed(env: &Env, symbols: &[&str]) -> Address {
        let id = env.register(reflector::WASM, ());
        let mut assets = vec![env];
        for s in symbols {
            assets.push_back(reflector::Asset::Other(Symbol::new(env, s)));
        }
        reflector::Client::new(env, &id).config(&reflector::ConfigData {
            admin: Address::generate(env),
            assets,
            base_asset: reflector::Asset::Other(Symbol::new(env, "USD")),
            cache_size: 0,
            decimals: 14,
            fee_config: reflector::FeeConfig::None,
            history_retention_period: 86_400_000,
            resolution: 300_000,
        });
        id
    }

    pub fn feeds(&self) -> soroban_sdk::Vec<Address> {
        vec![&self.env, self.crypto.clone(), self.fx.clone()]
    }

    /// Publishes one Reflector round at `ts` (seconds). `None` = no update for that asset.
    pub fn push_at(&self, feed: &Address, ts: u64, prices: &[Option<i128>]) {
        let mut mask = [0u8; 32];
        let mut list = vec![&self.env];
        for (i, p) in prices.iter().enumerate() {
            if let Some(p) = p {
                mask[i / 8] |= 1 << (i % 8);
                list.push_back(*p);
            }
        }
        if list.is_empty() {
            return;
        }
        let saved = self.env.ledger().timestamp();
        if saved < ts {
            self.env.ledger().set_timestamp(ts);
        }
        reflector::Client::new(&self.env, feed).set_price(
            &reflector::PriceUpdate { mask: Bytes::from_slice(&self.env, &mask[..(prices.len() + 7) / 8]), prices: list },
            &(ts * 1000),
        );
        self.env.ledger().set_timestamp(saved.max(self.env.ledger().timestamp()));
    }

    /// Publishes a round on both feeds at T0 + offset.
    pub fn push(&self, offset: i64, crypto: &[Option<i128>], fx: &[Option<i128>]) {
        let ts = (T0 as i64 + offset) as u64;
        self.push_at(&self.crypto, ts, crypto);
        self.push_at(&self.fx, ts, fx);
    }

    pub fn at(&self, ts: u64) {
        self.env.ledger().set_timestamp(ts);
    }

    pub fn player(&self, xlm: i128) -> Address {
        let a = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.xlm).mint(&a, &(xlm * 10_000_000));
        a
    }

    pub fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.xlm).balance(a)
    }

    pub fn market(&self, sym: &str) -> Market {
        let feed = if FX.contains(&sym) { 1 } else { 0 };
        Market { feed, symbol: Symbol::new(&self.env, sym) }
    }
}

/// One XLM in stroops.
pub const XLM: i128 = 10_000_000;
/// A Reflector price of `usd` dollars (14 decimals).
pub fn usd(v: f64) -> i128 {
    (v * 1e14) as i128
}
