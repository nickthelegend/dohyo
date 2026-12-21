//! Agon Squads: three players, one vault, two signatures to move it.
//!
//! The registry keeps each squad's name, members and vault on chain. It deploys the vault itself, in the same
//! call that seats the third member: an OpenZeppelin smart account whose only signers are the three members'
//! passkeys and whose threshold policy is 2. So a vault listed here can't be anything else, and nobody has to
//! trust a server to have built it right.
//!
//! An invite is a key, not a secret on chain. The founder's app makes a one-time ed25519 key, stores its public
//! half here and puts the private half in the link. Joining takes a signature over (this contract, the squad,
//! the joiner's own address), so someone watching the network can't copy an invite and take the seat.
//!
//! A squad's record is read from the Clash contract, which counts every fight the vault has had.
//!
//! Squads made before this contract existed are taken over in the constructor. Their keys and threshold are
//! read from the vault itself and must match, or the deploy fails.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, vec, xdr::ToXdr, Address,
    Bytes, BytesN, Env, Executable, IntoVal, Map, String, Symbol, Val, Vec,
};

include!("../../shared/results.rs");

pub const SEATS: u32 = 3;
pub const THRESHOLD: u32 = 2;
pub const MAX_NAME: u32 = 32;
/// Most squads one address can sit in.
pub const MAX_PER_MEMBER: u32 = 20;
pub const PAGE: u32 = 25;
/// A passkey is a 65-byte uncompressed P-256 point followed by its credential id.
const P256: u32 = 65;
const MAX_KEY: u32 = 65 + 128;

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 60 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NoSuchSquad = 1,
    BadName = 2,
    /// Not a passkey (65-byte point plus credential id) or a 32-byte ed25519 key.
    BadKey = 3,
    /// This address or this key already holds a seat.
    AlreadyIn = 4,
    /// All three seats are taken and the vault exists.
    Full = 5,
    NotFounder = 6,
    NotMember = 7,
    TooManySquads = 8,
    /// An older vault's code, signers or threshold are not what was claimed.
    VaultMismatch = 9,
}

/// The OpenZeppelin smart account's signer type.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Signer {
    Delegated(Address),
    External(Address, Bytes),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ContextRuleType {
    Default,
    CallContract(Address),
    CreateContract(BytesN<32>),
    CreateContractExternalRef(Address, String),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ContextRule {
    pub context_type: ContextRuleType,
    pub id: u32,
    pub name: String,
    pub policies: Vec<Address>,
    pub policy_ids: Vec<u32>,
    pub signer_ids: Vec<u32>,
    pub signers: Vec<Signer>,
    pub valid_until: Option<u32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ThresholdParams {
    pub threshold: u32,
}

#[contractclient(name = "AccountClient")]
pub trait AccountReads {
    fn get_context_rule(env: Env, context_rule_id: u32) -> ContextRule;
    fn get_context_rules_count(env: Env) -> u32;
}

#[contractclient(name = "PolicyClient")]
pub trait PolicyReads {
    fn get_threshold(env: Env, context_rule_id: u32, smart_account: Address) -> u32;
}

/// The OpenZeppelin parts a vault is made of, fixed at deploy.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Parts {
    pub account_wasm: BytesN<32>,
    pub webauthn: Address,
    pub ed25519: Address,
    pub policy: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Member {
    pub address: Address,
    pub name: String,
    /// The member's vault key: passkey point plus credential id, or a 32-byte ed25519 key.
    pub key: Bytes,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Squad {
    pub id: u64,
    pub name: String,
    pub founder: Address,
    pub members: Vec<Member>,
    /// Public half of the current invite key.
    pub invite: BytesN<32>,
    /// None until the third member joins.
    pub vault: Option<Address>,
    pub created_at: u64,
}

/// A squad made before this contract, checked against its vault in the constructor.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Older {
    pub name: String,
    pub vault: Address,
    pub members: Vec<Member>,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub balance: i128,
    pub stats: ClashStats,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Clash,
    Parts,
    Count,
    Squad(u64),
    Of(Address),
    Vault(Address),
}

#[contractevent(topics = ["squad", "create"])]
pub struct Created {
    #[topic]
    pub id: u64,
    pub founder: Address,
    pub name: String,
}

#[contractevent(topics = ["squad", "join"])]
pub struct Joined {
    #[topic]
    pub id: u64,
    pub who: Address,
    pub seats: u32,
}

#[contractevent(topics = ["squad", "leave"])]
pub struct Left {
    #[topic]
    pub id: u64,
    pub who: Address,
}

#[contractevent(topics = ["squad", "vault"])]
pub struct Vaulted {
    #[topic]
    pub id: u64,
    pub vault: Address,
}

#[contract]
pub struct SquadsContract;

fn inst<T: soroban_sdk::TryFromVal<Env, Val>>(env: &Env, key: &Key) -> T {
    env.storage().instance().get(key).unwrap()
}

fn put<V: IntoVal<Env, Val>>(env: &Env, key: &Key, v: &V) {
    env.storage().persistent().set(key, v);
    env.storage().persistent().extend_ttl(key, KEEP, KEEP);
}

fn load(env: &Env, id: u64) -> Result<Squad, Error> {
    env.storage().persistent().get(&Key::Squad(id)).ok_or(Error::NoSuchSquad)
}

fn named(name: &String) -> Result<(), Error> {
    if name.len() == 0 || name.len() > MAX_NAME {
        return Err(Error::BadName);
    }
    Ok(())
}

fn squads_of(env: &Env, who: &Address) -> Vec<u64> {
    env.storage().persistent().get(&Key::Of(who.clone())).unwrap_or(Vec::new(env))
}

fn seat(env: &Env, who: &Address, id: u64) -> Result<(), Error> {
    let mut v = squads_of(env, who);
    if v.len() >= MAX_PER_MEMBER {
        return Err(Error::TooManySquads);
    }
    v.push_back(id);
    put(env, &Key::Of(who.clone()), &v);
    Ok(())
}

fn signer(parts: &Parts, key: &Bytes) -> Result<Signer, Error> {
    match key.len() {
        32 => Ok(Signer::External(parts.ed25519.clone(), key.clone())),
        n if n > P256 && n <= MAX_KEY && key.get(0) == Some(4) => Ok(Signer::External(parts.webauthn.clone(), key.clone())),
        _ => Err(Error::BadKey),
    }
}

/// Two keys are the same key if they verify the same signatures: for passkeys that is the 65-byte point,
/// whatever credential id follows it.
fn same_key(a: &Bytes, b: &Bytes) -> bool {
    a == b || (a.len() > P256 && b.len() > P256 && a.slice(..P256) == b.slice(..P256))
}

fn member(parts: &Parts, squad: &Squad, address: &Address, name: String, key: Bytes) -> Result<Member, Error> {
    named(&name)?;
    signer(parts, &key)?;
    if squad.members.iter().any(|m| m.address == *address || same_key(&m.key, &key)) {
        return Err(Error::AlreadyIn);
    }
    Ok(Member { address: address.clone(), name, key })
}

fn next_id(env: &Env) -> u64 {
    let id = inst::<u64>(env, &Key::Count) + 1;
    env.storage().instance().set(&Key::Count, &id);
    env.storage().instance().extend_ttl(KEEP, KEEP);
    id
}

/// Builds the squad's vault: an OpenZeppelin smart account at an address fixed by this contract and the squad id.
fn deploy_vault(env: &Env, parts: &Parts, squad: &Squad) -> Result<Address, Error> {
    let mut signers = Vec::new(env);
    for m in squad.members.iter() {
        signers.push_back(signer(parts, &m.key)?);
    }
    let policies: Map<Address, Val> =
        Map::from_array(env, [(parts.policy.clone(), ThresholdParams { threshold: THRESHOLD }.into_val(env))]);
    Ok(env.deployer().with_current_contract(salt(env, squad.id)).deploy_v2(parts.account_wasm.clone(), (signers, policies)))
}

fn salt(env: &Env, id: u64) -> BytesN<32> {
    env.crypto().sha256(&(Symbol::new(env, "agon_squad"), id).to_xdr(env)).to_bytes()
}

/// An older vault is accepted only if its code is the OpenZeppelin account, its one rule holds exactly these
/// members' keys, and its threshold is 2.
fn check_older(env: &Env, parts: &Parts, o: &Older) -> Result<(), Error> {
    if o.vault.executable() != Some(Executable::Wasm(parts.account_wasm.clone())) || o.members.len() != SEATS {
        return Err(Error::VaultMismatch);
    }
    let account = AccountClient::new(env, &o.vault);
    let rule = account.get_context_rule(&0);
    if account.get_context_rules_count() != 1
        || rule.context_type != ContextRuleType::Default
        || rule.valid_until.is_some()
        || rule.policies != vec![env, parts.policy.clone()]
        || rule.signers.len() != SEATS
        || PolicyClient::new(env, &parts.policy).get_threshold(&0, &o.vault) != THRESHOLD
    {
        return Err(Error::VaultMismatch);
    }
    for m in o.members.iter() {
        if !rule.signers.contains(signer(parts, &m.key)?) {
            return Err(Error::VaultMismatch);
        }
    }
    Ok(())
}

#[contractimpl]
impl SquadsContract {
    pub fn __constructor(env: Env, token: Address, clash: Address, parts: Parts, older: Vec<Older>) -> Result<(), Error> {
        let s = env.storage().instance();
        s.set(&Key::Token, &token);
        s.set(&Key::Clash, &clash);
        s.set(&Key::Parts, &parts);
        s.set(&Key::Count, &0u64);
        for o in older.iter() {
            check_older(&env, &parts, &o)?;
            let mut squad = Squad {
                id: next_id(&env),
                name: o.name.clone(),
                founder: o.members.get(0).ok_or(Error::VaultMismatch)?.address,
                members: Vec::new(&env),
                invite: BytesN::from_array(&env, &[0; 32]),
                vault: Some(o.vault.clone()),
                created_at: o.created_at,
            };
            named(&squad.name)?;
            for m in o.members.iter() {
                let m = member(&parts, &squad, &m.address, m.name, m.key)?;
                seat(&env, &m.address, squad.id)?;
                squad.members.push_back(m);
            }
            put(&env, &Key::Vault(o.vault), &squad.id);
            put(&env, &Key::Squad(squad.id), &squad);
        }
        Ok(())
    }

    /// Starts a squad with the founder in the first seat.
    pub fn create(
        env: Env,
        founder: Address,
        name: String,
        member_name: String,
        key: Bytes,
        invite: BytesN<32>,
    ) -> Result<u64, Error> {
        founder.require_auth();
        named(&name)?;
        let id = next_id(&env);
        let mut squad = Squad {
            id,
            name: name.clone(),
            founder: founder.clone(),
            members: Vec::new(&env),
            invite,
            vault: None,
            created_at: env.ledger().timestamp(),
        };
        let m = member(&inst(&env, &Key::Parts), &squad, &founder, member_name, key)?;
        squad.members.push_back(m);
        seat(&env, &founder, id)?;
        put(&env, &Key::Squad(id), &squad);
        Created { id, founder, name }.publish(&env);
        Ok(id)
    }

    /// Takes a seat with an invite: `pass` is the invite key's signature over `invite_message(id, who)`.
    /// The third member's join deploys the vault.
    pub fn join(env: Env, id: u64, who: Address, name: String, key: Bytes, pass: BytesN<64>) -> Result<Squad, Error> {
        who.require_auth();
        let mut squad = load(&env, id)?;
        if squad.vault.is_some() {
            return Err(Error::Full);
        }
        let parts: Parts = inst(&env, &Key::Parts);
        let m = member(&parts, &squad, &who, name, key)?;
        env.crypto().ed25519_verify(&squad.invite, &Self::invite_message(env.clone(), id, who.clone()), &pass);
        squad.members.push_back(m);
        seat(&env, &who, id)?;
        Joined { id, who, seats: squad.members.len() }.publish(&env);
        if squad.members.len() == SEATS {
            let vault = deploy_vault(&env, &parts, &squad)?;
            put(&env, &Key::Vault(vault.clone()), &id);
            squad.vault = Some(vault.clone());
            Vaulted { id, vault }.publish(&env);
        }
        put(&env, &Key::Squad(id), &squad);
        env.storage().instance().extend_ttl(KEEP, KEEP);
        Ok(squad)
    }

    /// Replaces the invite key, so links already sent stop working.
    pub fn new_invite(env: Env, id: u64, invite: BytesN<32>) -> Result<(), Error> {
        let mut squad = load(&env, id)?;
        squad.founder.require_auth();
        if squad.vault.is_some() {
            return Err(Error::Full);
        }
        squad.invite = invite;
        put(&env, &Key::Squad(id), &squad);
        Ok(())
    }

    /// Empties a seat while the squad is forming: a member leaves, or the founder removes one.
    pub fn remove(env: Env, id: u64, by: Address, who: Address) -> Result<(), Error> {
        by.require_auth();
        let mut squad = load(&env, id)?;
        if squad.vault.is_some() {
            return Err(Error::Full);
        }
        if (by != who && by != squad.founder) || who == squad.founder {
            return Err(Error::NotFounder);
        }
        let i = squad.members.iter().position(|m| m.address == who).ok_or(Error::NotMember)?;
        squad.members.remove(i as u32);
        put(&env, &Key::Squad(id), &squad);
        let mut of = squads_of(&env, &who);
        if let Some(i) = of.first_index_of(id) {
            of.remove(i);
            put(&env, &Key::Of(who.clone()), &of);
        }
        Left { id, who }.publish(&env);
        Ok(())
    }

    /// What an invite key signs to let `who` into squad `id` of this contract.
    pub fn invite_message(env: Env, id: u64, who: Address) -> Bytes {
        (Symbol::new(&env, "agon_invite"), env.current_contract_address(), id, who).to_xdr(&env)
    }

    pub fn get(env: Env, id: u64) -> Result<Squad, Error> {
        load(&env, id)
    }

    /// Newest first. `before` = 0 starts at the newest.
    pub fn list(env: Env, before: u64, limit: u32) -> Vec<Squad> {
        let count: u64 = inst(&env, &Key::Count);
        let mut id = if before == 0 || before > count { count } else { before - 1 };
        let mut out = Vec::new(&env);
        while id > 0 && out.len() < limit.min(PAGE) {
            if let Ok(s) = load(&env, id) {
                out.push_back(s);
            }
            id -= 1;
        }
        out
    }

    pub fn count(env: Env) -> u64 {
        inst(&env, &Key::Count)
    }

    /// The squads an address sits in.
    pub fn of(env: Env, who: Address) -> Vec<u64> {
        squads_of(&env, &who)
    }

    /// The squad a vault belongs to, None for any other address.
    pub fn of_vault(env: Env, vault: Address) -> Option<u64> {
        env.storage().persistent().get(&Key::Vault(vault))
    }

    /// The vault's XLM and its fights, as counted by the Clash contract.
    pub fn record(env: Env, id: u64) -> Result<Record, Error> {
        let Some(vault) = load(&env, id)?.vault else {
            return Ok(Record { balance: 0, stats: ClashStats::default() });
        };
        Ok(Record {
            balance: token::TokenClient::new(&env, &inst(&env, &Key::Token)).balance(&vault),
            stats: ClashClient::new(&env, &inst(&env, &Key::Clash)).stats(&vault),
        })
    }

    pub fn parts(env: Env) -> Parts {
        inst(&env, &Key::Parts)
    }
}

#[cfg(test)]
mod test;
