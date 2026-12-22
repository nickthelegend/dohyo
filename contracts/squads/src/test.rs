extern crate std;
use super::*;
use agon_clash::{ClashContract, ClashContractClient, Market};
use ed25519_dalek::{Signer as _, SigningKey};
use soroban_sdk::{auth, Env, InvokeError};
use std::vec::Vec as StdVec;

include!("../../shared/testkit.rs");

/// The OpenZeppelin contracts Agon uses on testnet, fetched from the network.
mod oz_policy {
    soroban_sdk::contractimport!(file = "../fixtures/oz_threshold_policy.wasm");
}
mod oz_ed25519 {
    soroban_sdk::contractimport!(file = "../fixtures/oz_ed25519_verifier.wasm");
}
mod oz_webauthn {
    soroban_sdk::contractimport!(file = "../fixtures/oz_webauthn_verifier.wasm");
}
mod oz_account {
    soroban_sdk::contractimport!(file = "../fixtures/oz_smart_account.wasm");
}

const WEEK_OF_FIGHTS: u64 = T0 + 300;

struct T {
    k: Kit,
    clash: ClashContractClient<'static>,
    s: SquadsContractClient<'static>,
    parts: Parts,
}

/// A player with their own account address and their own signing key.
struct P {
    who: Address,
    sk: SigningKey,
}

fn parts(k: &Kit) -> Parts {
    Parts {
        account_wasm: k.env.deployer().upload_contract_wasm(oz_account::WASM),
        webauthn: k.env.register(oz_webauthn::WASM, ()),
        ed25519: k.env.register(oz_ed25519::WASM, ()),
        policy: k.env.register(oz_policy::WASM, ()),
    }
}

fn registry(k: &Kit, clash: &Address, parts: &Parts, older: Vec<Older>) -> SquadsContractClient<'static> {
    let id = k.env.register(SquadsContract, (k.xlm.clone(), clash.clone(), parts.clone(), older));
    SquadsContractClient::new(&k.env, &id)
}

fn setup() -> T {
    let k = Kit::new();
    let clash = k.env.register(ClashContract, (k.xlm.clone(), k.feeds(), 1u64));
    let parts = parts(&k);
    let s = registry(&k, &clash, &parts, Vec::new(&k.env));
    T { clash: ClashContractClient::new(&k.env, &clash), s, parts, k }
}

fn sk(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

impl T {
    fn str(&self, s: &str) -> String {
        String::from_str(&self.k.env, s)
    }
    fn p(&self, seed: u8) -> P {
        P { who: self.k.player(20), sk: sk(seed) }
    }
    fn key(&self, p: &P) -> Bytes {
        Bytes::from_array(&self.k.env, p.sk.verifying_key().as_bytes())
    }
    fn public(&self, k: &SigningKey) -> BytesN<32> {
        BytesN::from_array(&self.k.env, k.verifying_key().as_bytes())
    }
    /// What the invite link does: signs the joiner's address with the invite key.
    fn pass(&self, invite: &SigningKey, id: u64, who: &Address) -> BytesN<64> {
        let m: StdVec<u8> = self.s.invite_message(&id, who).iter().collect();
        BytesN::from_array(&self.k.env, &invite.sign(&m).to_bytes())
    }
    fn create(&self, p: &P, invite: &SigningKey) -> u64 {
        self.s.create(&p.who, &self.str("Iron Lotus"), &self.str("Ada"), &self.key(p), &self.public(invite))
    }
    fn join(&self, id: u64, p: &P, invite: &SigningKey) -> Squad {
        self.s.join(&id, &p.who, &self.str("Bo"), &self.key(p), &self.pass(invite, id, &p.who))
    }
    fn full(&self, ps: [&P; 3]) -> Squad {
        let inv = sk(99);
        let id = self.create(ps[0], &inv);
        self.join(id, ps[1], &inv);
        self.join(id, ps[2], &inv)
    }
    /// Asks the real vault whether these members' signatures authorise a transfer out of it.
    fn vault_allows(&self, vault: &Address, signers: &[&P]) -> bool {
        let env = &self.k.env;
        let account = oz_account::Client::new(env, vault);
        let payload = BytesN::from_array(env, &[7; 32]);
        let rules = vec![env, 0u32];
        let digest = account.auth_digest(&oz_account::AuthDigestPreimage {
            account: vault.clone(),
            context_rule_ids: rules.clone(),
            signature_payload: payload.clone(),
        });
        let mut sigs = Map::new(env);
        for p in signers {
            let sig = p.sk.sign(&digest.to_array()).to_bytes();
            sigs.set(
                oz_account::Signer::External(self.parts.ed25519.clone(), self.key(p)),
                Bytes::from_array(env, &sig),
            );
        }
        let ctx = auth::Context::Contract(auth::ContractContext {
            contract: self.k.xlm.clone(),
            fn_name: Symbol::new(env, "transfer"),
            args: (vault.clone(), self.k.player(0), XLM).into_val(env),
        });
        env.try_invoke_contract_check_auth::<InvokeError>(
            vault,
            &payload,
            oz_account::AuthPayload { context_rule_ids: rules, signers: sigs }.into_val(env),
            &vec![env, ctx],
        )
        .is_ok()
    }
}

#[test]
fn the_third_join_deploys_a_vault_that_two_members_can_move_and_one_cannot() {
    let t = setup();
    let (a, b, c, mallory) = (t.p(1), t.p(2), t.p(3), t.p(4));
    let inv = sk(99);
    let id = t.create(&a, &inv);
    assert_eq!(t.join(id, &b, &inv).vault, None);
    let squad = t.join(id, &c, &inv);
    let vault = squad.vault.clone().unwrap();
    assert_eq!(t.s.get(&id), squad);
    assert_eq!(t.s.of_vault(&vault), Some(id));
    assert_eq!(vault.executable(), Some(Executable::Wasm(t.parts.account_wasm.clone())));
    assert!(t.vault_allows(&vault, &[&a, &b]));
    assert!(t.vault_allows(&vault, &[&c, &a]));
    assert!(!t.vault_allows(&vault, &[&a]));
    assert!(!t.vault_allows(&vault, &[&a, &mallory]));
    assert!(!t.vault_allows(&vault, &[]));
}

#[test]
fn a_stranger_without_the_link_cannot_take_a_seat() {
    let t = setup();
    let (a, eve) = (t.p(1), t.p(6));
    let id = t.create(&a, &sk(99));
    let forged = t.pass(&sk(98), id, &eve.who);
    assert!(t.s.try_join(&id, &eve.who, &t.str("Eve"), &t.key(&eve), &forged).is_err());
    assert_eq!(t.s.get(&id).members.len(), 1);
}

#[test]
fn an_invite_copied_from_the_network_does_not_work_for_someone_else() {
    let t = setup();
    let (a, b, eve) = (t.p(1), t.p(2), t.p(6));
    let inv = sk(99);
    let id = t.create(&a, &inv);
    let bobs = t.pass(&inv, id, &b.who); // seen by Eve before it lands
    assert!(t.s.try_join(&id, &eve.who, &t.str("Eve"), &t.key(&eve), &bobs).is_err());
    // Nor does a pass for one squad open another one with the same invite key.
    let other = t.create(&a, &inv);
    assert!(t.s.try_join(&other, &b.who, &t.str("Bo"), &t.key(&b), &bobs).is_err());
    assert_eq!(t.s.join(&id, &b.who, &t.str("Bo"), &t.key(&b), &bobs).members.len(), 2);
}

#[test]
fn a_new_invite_kills_the_old_link() {
    let t = setup();
    let (a, b) = (t.p(1), t.p(2));
    let id = t.create(&a, &sk(99));
    t.s.new_invite(&id, &t.public(&sk(50)));
    assert!(t.s.try_join(&id, &b.who, &t.str("Bo"), &t.key(&b), &t.pass(&sk(99), id, &b.who)).is_err());
    assert_eq!(t.join(id, &b, &sk(50)).members.len(), 2);
}

#[test]
fn one_person_cannot_hold_two_of_the_three_keys() {
    let t = setup();
    let (a, b) = (t.p(1), t.p(2));
    let inv = sk(99);
    let id = t.create(&a, &inv);
    t.join(id, &b, &inv);
    let try_key = |who: &Address, key: &Bytes| t.s.try_join(&id, who, &t.str("Again"), key, &t.pass(&inv, id, who));
    assert_eq!(try_key(&b.who, &t.key(&t.p(9))).err(), Some(Ok(Error::AlreadyIn)));
    assert_eq!(try_key(&t.k.player(1), &t.key(&b)).err(), Some(Ok(Error::AlreadyIn)));
    // The same passkey point under a second credential id is still the same key.
    let point = [&[4u8][..], &[5u8; 64]].concat();
    let pk = |cred: &[u8]| Bytes::from_slice(&t.k.env, &[&point[..], cred].concat());
    let id = t.s.create(&a.who, &t.str("Owls"), &t.str("Ada"), &pk(b"one"), &t.public(&inv));
    let who = t.k.player(1);
    let r = t.s.try_join(&id, &who, &t.str("Bo"), &pk(b"two"), &t.pass(&inv, id, &who));
    assert_eq!(r.err(), Some(Ok(Error::AlreadyIn)));
}

#[test]
fn a_full_squad_takes_nobody_else_and_its_seats_are_fixed() {
    let t = setup();
    let (a, b, c, d) = (t.p(1), t.p(2), t.p(3), t.p(4));
    let s = t.full([&a, &b, &c]);
    let r = t.s.try_join(&s.id, &d.who, &t.str("Dee"), &t.key(&d), &t.pass(&sk(99), s.id, &d.who));
    assert_eq!(r.err(), Some(Ok(Error::Full)));
    assert_eq!(t.s.try_remove(&s.id, &a.who, &b.who), Err(Ok(Error::Full)));
    assert_eq!(t.s.try_new_invite(&s.id, &t.public(&sk(5))), Err(Ok(Error::Full)));
}

#[test]
fn only_the_founder_removes_others_while_a_squad_forms() {
    let t = setup();
    let (a, b, c) = (t.p(1), t.p(2), t.p(3));
    let inv = sk(99);
    let id = t.create(&a, &inv);
    t.join(id, &b, &inv);
    assert_eq!(t.s.try_remove(&id, &c.who, &b.who), Err(Ok(Error::NotFounder)));
    assert_eq!(t.s.try_remove(&id, &b.who, &a.who), Err(Ok(Error::NotFounder)));
    assert_eq!(t.s.of(&b.who), vec![&t.k.env, id]);
    t.s.remove(&id, &a.who, &b.who);
    assert_eq!((t.s.get(&id).members.len(), t.s.of(&b.who).len()), (1, 0));
    t.join(id, &c, &inv);
    t.s.remove(&id, &c.who, &c.who); // leaving on your own
    assert_eq!(t.s.get(&id).members.len(), 1);
}

#[test]
fn every_change_needs_its_owners_signature() {
    let t = setup();
    let (a, b) = (t.p(1), t.p(2));
    let inv = sk(99);
    let id = t.create(&a, &inv);
    t.k.env.set_auths(&[]);
    assert!(t.s.try_create(&a.who, &t.str("X"), &t.str("A"), &t.key(&a), &t.public(&inv)).is_err());
    assert!(t.s.try_join(&id, &b.who, &t.str("Bo"), &t.key(&b), &t.pass(&inv, id, &b.who)).is_err());
    assert!(t.s.try_new_invite(&id, &t.public(&b.sk)).is_err());
    assert!(t.s.try_remove(&id, &a.who, &a.who).is_err());
}

#[test]
fn names_and_keys_are_checked() {
    let t = setup();
    let a = t.p(1);
    let inv = t.public(&sk(99));
    let long = t.str("a name that is much too long to show");
    for name in ["", "a name that is much too long to show"] {
        let r = t.s.try_create(&a.who, &t.str(name), &t.str("Ada"), &t.key(&a), &inv);
        assert_eq!(r.err(), Some(Ok(Error::BadName)));
    }
    assert_eq!(t.s.try_create(&a.who, &t.str("Owls"), &long, &t.key(&a), &inv).err(), Some(Ok(Error::BadName)));
    for bad in [&[1u8; 31][..], &[4u8; 65], &[3u8; 90], &[4u8; 200]] {
        let r = t.s.try_create(&a.who, &t.str("Owls"), &t.str("Ada"), &Bytes::from_slice(&t.k.env, bad), &inv);
        assert_eq!(r.err(), Some(Ok(Error::BadKey)));
    }
}

#[test]
fn a_squads_record_is_what_the_clash_contract_counted() {
    let t = setup();
    let (a, b, c) = (t.p(1), t.p(2), t.p(3));
    let s = t.full([&a, &b, &c]);
    let vault = s.vault.unwrap();
    assert_eq!(t.s.record(&s.id), Record { balance: 0, stats: ClashStats::default() });
    TokenClient::new(&t.k.env, &t.k.xlm).transfer(&a.who, &vault, &(5 * XLM));
    let side = |sym: &str, up| agon_clash::Side { market: t.k.market(sym), up };
    let id = t.clash.open(&vault, &side("XLM", true), &Some(side("XLM", false)), &XLM, &WEEK_OF_FIGHTS, &1, &None);
    t.clash.join(&id, &t.k.player(10), &side("XLM", false));
    let fx = [Some(107_000_000_000_000), Some(367_000_000_000_000_000)];
    for (o, x) in [(300, 0.12), (600, 0.13)] {
        t.k.push(o, &[Some(usd(45_000.0)), Some(usd(3_000.0)), Some(usd(x)), Some(usd(140.0))], &fx);
    }
    t.k.at(WEEK_OF_FIGHTS + 300);
    t.clash.settle(&id);
    let r = t.s.record(&s.id);
    assert_eq!((r.stats.fights, r.stats.wins, r.balance), (1, 1, 6 * XLM));
}

#[test]
fn older_vaults_are_taken_over_only_if_the_chain_agrees() {
    let t = setup();
    let env = &t.k.env;
    let ps = [t.p(1), t.p(2), t.p(3)];
    let deploy = |salt: u8, threshold: u32| {
        let mut signers: Vec<Signer> = Vec::new(env);
        for p in &ps {
            signers.push_back(Signer::External(t.parts.ed25519.clone(), t.key(p)));
        }
        let pol: Map<Address, Val> =
            Map::from_array(env, [(t.parts.policy.clone(), ThresholdParams { threshold }.into_val(env))]);
        env.deployer()
            .with_address(Address::generate(env), BytesN::from_array(env, &[salt; 32]))
            .deploy_v2(t.parts.account_wasm.clone(), (signers, pol))
    };
    let older = |vault: &Address, keys: [&P; 3]| {
        let mut members = Vec::new(env);
        for p in keys {
            members.push_back(Member { address: p.who.clone(), name: t.str("Ada"), key: t.key(p) });
        }
        vec![env, Older { name: t.str("Iron Lotus"), vault: vault.clone(), members, created_at: 1 }]
    };
    let good = deploy(1, 2);
    let s = registry(&t.k, &t.clash.address, &t.parts, older(&good, [&ps[0], &ps[1], &ps[2]]));
    assert_eq!((s.count(), s.get(&1).vault, s.of(&ps[1].who)), (1, Some(good.clone()), vec![env, 1]));
    let mallory = t.p(7);
    let one_key = deploy(2, 1);
    let bad = [
        older(&good, [&ps[0], &ps[1], &mallory]),              // someone else's key
        older(&one_key, [&ps[0], &ps[1], &ps[2]]),             // one signature is enough to move it
        older(&t.clash.address, [&ps[0], &ps[1], &ps[2]]),     // not a vault at all
    ];
    for o in bad {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| registry(&t.k, &t.clash.address, &t.parts, o)));
        assert!(r.is_err());
    }
}

#[test]
fn squads_list_newest_first_and_a_member_is_capped() {
    let t = setup();
    let a = t.p(1);
    let ids: StdVec<u64> = (0..MAX_PER_MEMBER).map(|_| t.create(&a, &sk(99))).collect();
    let r = t.s.try_create(&a.who, &t.str("One more"), &t.str("Ada"), &t.key(&a), &t.public(&sk(99)));
    assert_eq!(r.err(), Some(Ok(Error::TooManySquads)));
    let page: StdVec<u64> = t.s.list(&0, &5).iter().map(|s| s.id).collect();
    assert_eq!(page, [20, 19, 18, 17, 16]);
    let next: StdVec<u64> = t.s.list(&16, &50).iter().map(|s| s.id).collect();
    assert_eq!((next[0], next.len(), ids.len()), (15, 15, 20));
    assert_eq!(t.s.try_get(&99).err(), Some(Ok(Error::NoSuchSquad)));
}
