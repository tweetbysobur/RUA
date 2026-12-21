//! End-to-end tests with real Groth16 proofs from the `zkpay` prover and the
//! real verifier contract. Nothing in the proof path is mocked.

extern crate std;

use super::{Error, Proof, Wallet, WalletClient};
use ark_bn254::Fr;
use ark_ff::Zero;
use rand_chacha::{rand_core::SeedableRng, ChaCha20Rng};
use rua_verifier::{VerificationKey, Verifier, VerifierClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, U256,
};
use std::string::String;
use zkpay::{fr_be, g1_bytes, g2_bytes, merchant_id, Policy, MAX_MERCHANTS};

const XLM: i128 = 10_000_000;
const DAY: u64 = 86_400;

struct Setup {
    env: Env,
    wallet: WalletClient<'static>,
    token: TokenClient<'static>,
    verifier: Address,
    pk: ark_groth16::ProvingKey<ark_bn254::Bn254>,
    policy: Policy,
    shop: Address,
    cafe: Address,
    stranger: Address,
    owner: Address,
    refs: std::cell::Cell<u8>,
}

fn strkey(a: &Address) -> String {
    let s = a.to_string();
    let mut buf = [0u8; 56];
    s.copy_into_slice(&mut buf);
    String::from_utf8(buf.to_vec()).unwrap()
}

fn bytes<const N: usize>(env: &Env, b: [u8; N]) -> BytesN<N> {
    BytesN::from_array(env, &b)
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().with_mut(|l| l.timestamp = 20_000 * DAY + 3_600);

    let mut rng = ChaCha20Rng::seed_from_u64(7);
    let (pk, vk) = zkpay::setup(&mut rng).unwrap();
    let vk_arg = VerificationKey {
        alpha: bytes(&env, g1_bytes(&vk.alpha_g1)),
        beta: bytes(&env, g2_bytes(&vk.beta_g2)),
        gamma: bytes(&env, g2_bytes(&vk.gamma_g2)),
        delta: bytes(&env, g2_bytes(&vk.delta_g2)),
        ic: {
            let mut v = vec![&env];
            for p in &vk.gamma_abc_g1 {
                v.push_back(bytes(&env, g1_bytes(p)));
            }
            v
        },
    };
    let verifier = env.register(Verifier, (vk_arg,));

    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let shop = Address::generate(&env);
    let cafe = Address::generate(&env);
    let stranger = Address::generate(&env);

    let mut merchants = [Fr::zero(); MAX_MERCHANTS];
    merchants[0] = merchant_id(&strkey(&shop));
    merchants[1] = merchant_id(&strkey(&cafe));
    let policy = Policy { merchants, per_payment_cap: 5 * XLM as u64, daily_cap: 12 * XLM as u64, salt: Fr::from(99u64) };

    let sac = env.register_stellar_asset_contract_v2(owner.clone());
    let token_id = sac.address();
    let wallet_id = env.register(
        Wallet,
        (owner.clone(), agent, token_id.clone(), verifier.clone(), bytes(&env, fr_be(&policy.commitment()))),
    );
    StellarAssetClient::new(&env, &token_id).mint(&wallet_id, &(100 * XLM));

    let wallet = WalletClient::new(&env, &wallet_id);
    let token = TokenClient::new(&env, &token_id);
    // Clients borrow env; leak a clone so the struct can own them for the test.
    let env_static: &'static Env = std::boxed::Box::leak(std::boxed::Box::new(env.clone()));
    Setup {
        wallet: WalletClient::new(env_static, &wallet.address),
        token: TokenClient::new(env_static, &token.address),
        env,
        verifier,
        pk,
        policy,
        shop,
        cafe,
        stranger,
        owner,
        refs: std::cell::Cell::new(0),
    }
}

impl Setup {
    /// A payment reference that has not been used yet.
    fn fresh_ref(&self) -> BytesN<32> {
        let n = self.refs.get() + 1;
        self.refs.set(n);
        bytes(&self.env, [n; 32])
    }

    /// Proof for the wallet's next payment slot.
    fn prove(&self, policy: &Policy, merchant: &Address, amount: i128, spent: i128) -> Proof {
        self.prove_at(policy, merchant, amount, spent, self.wallet.nonce())
    }

    fn prove_at(&self, policy: &Policy, merchant: &Address, amount: i128, spent: i128, nonce: u64) -> Proof {
        let mut rng = ChaCha20Rng::seed_from_u64(amount as u64 ^ spent as u64 ^ nonce);
        let (proof, _) = zkpay::prove(&self.pk, policy, merchant_id(&strkey(merchant)), amount as u64, spent as u64, nonce, &mut rng)
            .expect("policy allows this payment");
        Proof {
            a: bytes(&self.env, g1_bytes(&proof.a)),
            b: bytes(&self.env, g2_bytes(&proof.b)),
            c: bytes(&self.env, g1_bytes(&proof.c)),
        }
    }
}

fn rejected(s: &Setup, merchant: &Address, amount: i128, proof: &Proof) -> Error {
    match s.wallet.try_pay(merchant, &amount, &s.fresh_ref(), proof) {
        Err(Ok(e)) => e,
        other => panic!("expected a contract error, got {:?}", other.map(|_| ())),
    }
}

#[test]
fn merchant_id_matches_prover() {
    let s = setup();
    let on_chain = s.wallet.merchant_id(&s.shop);
    assert_eq!(on_chain.to_array(), fr_be(&merchant_id(&strkey(&s.shop))));
}

#[test]
fn pays_approved_merchant_inside_limits() {
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, 3 * XLM, 0);
    s.wallet.pay(&s.shop, &(3 * XLM), &s.fresh_ref(), &proof);
    assert_eq!(s.token.balance(&s.shop), 3 * XLM);
    assert_eq!(s.wallet.spent_today(), 3 * XLM);

    let proof = s.prove(&s.policy, &s.cafe, 5 * XLM, 3 * XLM);
    s.wallet.pay(&s.cafe, &(5 * XLM), &s.fresh_ref(), &proof);
    assert_eq!(s.token.balance(&s.cafe), 5 * XLM);
    let st = s.wallet.status();
    assert_eq!(st.spent_today, 8 * XLM);
    assert_eq!(st.balance, 92 * XLM);
}

#[test]
fn proof_for_one_merchant_cannot_pay_another() {
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    assert_eq!(rejected(&s, &s.stranger, XLM, &proof), Error::ProofRejected);
    assert_eq!(rejected(&s, &s.cafe, XLM, &proof), Error::ProofRejected);
    assert_eq!(s.token.balance(&s.stranger), 0);
}

#[test]
fn proof_is_bound_to_amount() {
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    assert_eq!(rejected(&s, &s.shop, 2 * XLM, &proof), Error::ProofRejected);
}

#[test]
fn unapproved_merchant_gets_no_proof() {
    let s = setup();
    let err = s.policy.check(merchant_id(&strkey(&s.stranger)), XLM as u64, 0).unwrap_err();
    assert_eq!(err, zkpay::PolicyError::MerchantNotApproved);
}

#[test]
fn daily_cap_holds_and_stale_proofs_fail() {
    let s = setup();
    let first = s.prove(&s.policy, &s.shop, 5 * XLM, 0);
    s.wallet.pay(&s.shop, &(5 * XLM), &s.fresh_ref(), &first);
    // Replaying the first proof: spent_today is now 5 XLM, so inputs differ.
    assert_eq!(rejected(&s, &s.shop, 5 * XLM, &first), Error::ProofRejected);

    let second = s.prove(&s.policy, &s.shop, 5 * XLM, 5 * XLM);
    s.wallet.pay(&s.shop, &(5 * XLM), &s.fresh_ref(), &second);
    // 10 XLM spent, cap is 12: a 5 XLM payment cannot be proven.
    let err = s.policy.check(merchant_id(&strkey(&s.shop)), 5 * XLM as u64, 10 * XLM as u64).unwrap_err();
    assert_eq!(err, zkpay::PolicyError::OverDailyCap);
    // 2 XLM still fits.
    let third = s.prove(&s.policy, &s.shop, 2 * XLM, 10 * XLM);
    s.wallet.pay(&s.shop, &(2 * XLM), &s.fresh_ref(), &third);
    assert_eq!(s.wallet.spent_today(), 12 * XLM);
}

#[test]
fn proof_cannot_be_replayed_on_a_later_day() {
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    s.wallet.pay(&s.shop, &XLM, &s.fresh_ref(), &proof);
    // Next day spent_today is 0 again, so only the counter stops a replay.
    s.env.ledger().with_mut(|l| l.timestamp += DAY);
    assert_eq!(rejected(&s, &s.shop, XLM, &proof), Error::ProofRejected);
}

#[test]
fn proof_held_back_for_a_later_slot_is_rejected() {
    let s = setup();
    let later = s.prove_at(&s.policy, &s.shop, XLM, 0, 1);
    assert_eq!(rejected(&s, &s.shop, XLM, &later), Error::ProofRejected);
    assert_eq!(s.wallet.nonce(), 0);
}

#[test]
fn new_day_resets_spend() {
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, 5 * XLM, 0);
    s.wallet.pay(&s.shop, &(5 * XLM), &s.fresh_ref(), &proof);
    s.env.ledger().with_mut(|l| l.timestamp += DAY);
    assert_eq!(s.wallet.spent_today(), 0);
    let proof = s.prove(&s.policy, &s.shop, 5 * XLM, 0);
    s.wallet.pay(&s.shop, &(5 * XLM), &s.fresh_ref(), &proof);
    assert_eq!(s.token.balance(&s.shop), 10 * XLM);
}

#[test]
fn pause_blocks_payments() {
    let s = setup();
    s.wallet.set_paused(&true);
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    assert_eq!(rejected(&s, &s.shop, XLM, &proof), Error::Paused);
    s.wallet.set_paused(&false);
    s.wallet.pay(&s.shop, &XLM, &s.fresh_ref(), &proof);
}

#[test]
fn new_policy_voids_old_proofs() {
    let s = setup();
    let old = s.prove(&s.policy, &s.shop, XLM, 0);
    let mut tighter = s.policy.clone();
    tighter.per_payment_cap = XLM as u64 / 2;
    tighter.salt = Fr::from(100u64);
    s.wallet.set_policy(&bytes(&s.env, fr_be(&tighter.commitment())));
    assert_eq!(rejected(&s, &s.shop, XLM, &old), Error::ProofRejected);
    let ok = s.prove(&tighter, &s.shop, XLM / 2, 0);
    s.wallet.pay(&s.shop, &(XLM / 2), &s.fresh_ref(), &ok);
}

#[test]
fn commitment_outside_the_field_is_refused() {
    let s = setup();
    let too_big = BytesN::from_array(&s.env, &[0xff; 32]);
    assert_eq!(s.wallet.try_set_policy(&too_big), Err(Ok(Error::BadCommitment)));
}

#[test]
fn bad_amounts_rejected_before_verifying() {
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    assert_eq!(rejected(&s, &s.shop, 0, &proof), Error::BadAmount);
    assert_eq!(rejected(&s, &s.shop, -XLM, &proof), Error::BadAmount);
}

#[test]
fn only_agent_can_pay_and_only_owner_can_withdraw() {
    let s = setup();
    let agent = s.wallet.status().agent;
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    s.wallet.pay(&s.shop, &XLM, &s.fresh_ref(), &proof);
    assert_eq!(s.env.auths()[0].0, agent);

    s.wallet.withdraw(&s.owner, &(10 * XLM));
    assert_eq!(s.env.auths()[0].0, s.owner);
    assert_eq!(s.token.balance(&s.owner), 10 * XLM);
}

#[test]
fn verifier_rejects_bad_inputs() {
    let s = setup();
    let v = VerifierClient::new(&s.env, &s.verifier);
    assert_eq!(v.input_count(), 5);
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    let vp = rua_verifier::Proof { a: proof.a.clone(), b: proof.b.clone(), c: proof.c.clone() };
    let commitment = U256::from_be_bytes(&s.env, &bytes(&s.env, fr_be(&s.policy.commitment())).into());
    let merchant = U256::from_be_bytes(&s.env, &s.wallet.merchant_id(&s.shop).into());
    let good = vec![&s.env, commitment.clone(), merchant.clone(), U256::from_u128(&s.env, XLM as u128), U256::from_u32(&s.env, 0), U256::from_u32(&s.env, 0)];
    assert!(v.verify(&vp, &good));
    // Too few inputs.
    assert!(!v.verify(&vp, &vec![&s.env, commitment.clone()]));
    // Amount shifted by the field modulus: same value mod r, must still fail.
    let r = U256::from_be_bytes(
        &s.env,
        &bytes(
            &s.env,
            [
                0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d, 0x28, 0x33, 0xe8, 0x48, 0x79,
                0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
            ],
        )
        .into(),
    );
    let shifted = r.add(&U256::from_u128(&s.env, XLM as u128));
    assert!(!v.verify(&vp, &vec![&s.env, commitment, merchant, shifted, U256::from_u32(&s.env, 0), U256::from_u32(&s.env, 0)]));
}

#[test]
fn paid_event_carries_reference_and_commitment() {
    use soroban_sdk::{testutils::Events as _, Event as _};
    let s = setup();
    let proof = s.prove(&s.policy, &s.shop, XLM, 0);
    let reference = bytes(&s.env, [0xab; 32]);
    let commitment = s.wallet.status().commitment;
    s.wallet.pay(&s.shop, &XLM, &reference, &proof);
    // events() holds the last invocation only, so read it before other calls.
    let ours = s.env.events().all().filter_by_contract(&s.wallet.address);

    let expected = super::Paid {
        merchant: s.shop.clone(),
        amount: XLM,
        spent_today: XLM,
        day: 20_000,
        nonce: 0,
        reference: reference.clone(),
        commitment,
    }
    .to_xdr(&s.env, &s.wallet.address);
    assert_eq!(ours.events().last(), Some(&expected));
    assert!(s.wallet.reference_used(&reference));
}

#[test]
fn reused_reference_is_refused_before_money_moves() {
    let s = setup();
    let reference = bytes(&s.env, [0xcd; 32]);
    let first = s.prove(&s.policy, &s.shop, XLM, 0);
    s.wallet.pay(&s.shop, &XLM, &reference, &first);
    let before = s.token.balance(&s.shop);

    // A valid proof for the next slot, but the same reference.
    let second = s.prove(&s.policy, &s.shop, XLM, XLM);
    match s.wallet.try_pay(&s.shop, &XLM, &reference, &second) {
        Err(Ok(e)) => assert_eq!(e, Error::ReferenceUsed),
        other => panic!("expected ReferenceUsed, got {:?}", other.map(|_| ())),
    }
    assert_eq!(s.token.balance(&s.shop), before);
    assert_eq!(s.wallet.nonce(), 1);

    // The same proof with a fresh reference goes through.
    s.wallet.pay(&s.shop, &XLM, &s.fresh_ref(), &second);
    assert_eq!(s.wallet.nonce(), 2);
}
