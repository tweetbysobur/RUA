//! End-to-end tests with real Groth16 proofs from the `zkpay` prover and the
//! real verifier contract. Nothing in the proof path is mocked.

extern crate std;

use super::{Error, Mandate, MandateStatus, Proof, Wallet, WalletClient, MIN_RECOVERY_DELAY};
use ark_bn254::Fr;
use ark_ff::Zero;
use rand_chacha::{rand_core::SeedableRng, ChaCha20Rng};
use rua_verifier::{VerificationKey, Verifier, VerifierClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, IntoVal, U256,
};
use std::string::String;
use zkpay::{fr_be, g1_bytes, g2_bytes, merchant_id, task_hash, Policy, MAX_MERCHANTS};

const XLM: i128 = 10_000_000;
const DAY: u64 = 86_400;
const T0: u64 = 20_000 * DAY + 3_600;

struct Setup {
    env: Env,
    wallet: WalletClient<'static>,
    token: TokenClient<'static>,
    token_id: Address,
    verifier: Address,
    pk: ark_groth16::ProvingKey<ark_bn254::Bn254>,
    policy: Policy,
    owner: Address,
    agent: Address,
    shop: Address,
    cafe: Address,
    stranger: Address,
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

fn leak<T>(v: T) -> &'static T {
    std::boxed::Box::leak(std::boxed::Box::new(v))
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().with_mut(|l| l.timestamp = T0);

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
    let policy = Policy {
        merchants,
        per_payment_limit: 5 * XLM as u64,
        budget: 12 * XLM as u64,
        task: task_hash("research"),
        salt: Fr::from(99u64),
    };

    let sac = env.register_stellar_asset_contract_v2(owner.clone());
    let token_id = sac.address();
    let wallet_id = env.register(Wallet, (owner.clone(), token_id.clone(), verifier.clone()));
    StellarAssetClient::new(&env, &token_id).mint(&wallet_id, &(100 * XLM));

    let env_static: &'static Env = leak(env.clone());
    let s = Setup {
        wallet: WalletClient::new(env_static, &wallet_id),
        token: TokenClient::new(env_static, &token_id),
        token_id,
        env,
        verifier,
        pk,
        policy,
        owner,
        agent,
        shop,
        cafe,
        stranger,
        refs: std::cell::Cell::new(0),
    };
    // Mandate 1: the agent, a one-day window.
    assert_eq!(
        s.wallet
            .create_mandate(&s.agent, &s.commitment(&s.policy), &T0, &(T0 + DAY)),
        1
    );
    s
}

impl Setup {
    fn commitment(&self, p: &Policy) -> BytesN<32> {
        bytes(&self.env, fr_be(&p.commitment()))
    }

    /// A payment reference that has not been used yet.
    fn fresh_ref(&self) -> BytesN<32> {
        let n = self.refs.get() + 1;
        self.refs.set(n);
        bytes(&self.env, [n; 32])
    }

    /// Proof for the mandate's next payment, using the mandate's current state.
    fn prove(
        &self,
        wallet: &WalletClient,
        id: u32,
        policy: &Policy,
        merchant: &Address,
        amount: i128,
    ) -> Proof {
        let m = wallet.mandate(&id);
        self.prove_at(wallet, id, policy, merchant, amount, m.spent, m.nonce)
    }

    #[allow(clippy::too_many_arguments)]
    fn prove_at(
        &self,
        wallet: &WalletClient,
        id: u32,
        policy: &Policy,
        merchant: &Address,
        amount: i128,
        spent: i128,
        nonce: u64,
    ) -> Proof {
        let nid: [u8; 32] = self.env.ledger().network_id().to_array();
        let ctx = zkpay::context(&nid, &strkey(&wallet.address), id);
        let mut rng = ChaCha20Rng::seed_from_u64(amount as u64 ^ spent as u64 ^ nonce ^ id as u64);
        let (proof, _) = zkpay::prove(
            &self.pk,
            policy,
            ctx,
            merchant_id(&strkey(merchant)),
            amount as u64,
            spent as u64,
            nonce,
            &mut rng,
        )
        .expect("policy allows this payment");
        Proof {
            a: bytes(&self.env, g1_bytes(&proof.a)),
            b: bytes(&self.env, g2_bytes(&proof.b)),
            c: bytes(&self.env, g1_bytes(&proof.c)),
        }
    }

    fn pay(&self, id: u32, merchant: &Address, amount: i128, proof: &Proof) {
        self.wallet
            .pay(&id, merchant, &amount, &self.fresh_ref(), proof);
    }

    fn rejected(&self, id: u32, merchant: &Address, amount: i128, proof: &Proof) -> Error {
        match self
            .wallet
            .try_pay(&id, merchant, &amount, &self.fresh_ref(), proof)
        {
            Err(Ok(e)) => e,
            other => panic!("expected a contract error, got {:?}", other.map(|_| ())),
        }
    }

    fn at(&self, t: u64) {
        self.env.ledger().with_mut(|l| l.timestamp = t);
    }
}

#[test]
fn merchant_id_and_context_match_prover() {
    let s = setup();
    assert_eq!(
        s.wallet.merchant_id(&s.shop),
        bytes(&s.env, fr_be(&merchant_id(&strkey(&s.shop))))
    );
    let nid: [u8; 32] = s.env.ledger().network_id().to_array();
    for id in [1u32, 2, 77] {
        assert_eq!(
            s.wallet.context(&id),
            bytes(
                &s.env,
                fr_be(&zkpay::context(&nid, &strkey(&s.wallet.address), id))
            )
        );
    }
}

#[test]
fn mandate_pays_approved_merchants_inside_its_limits() {
    let s = setup();
    let m: Mandate = s.wallet.mandate(&1);
    assert_eq!(
        (m.status, m.spent, m.nonce, m.agent.clone()),
        (MandateStatus::Active, 0, 0, s.agent.clone())
    );

    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, 3 * XLM);
    s.pay(1, &s.shop, 3 * XLM, &proof);
    assert_eq!(s.env.auths()[0].0, s.agent);
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.cafe, 5 * XLM);
    s.pay(1, &s.cafe, 5 * XLM, &proof);

    assert_eq!(s.token.balance(&s.shop), 3 * XLM);
    assert_eq!(s.token.balance(&s.cafe), 5 * XLM);
    let m = s.wallet.mandate(&1);
    assert_eq!((m.spent, m.nonce), (8 * XLM, 2));
    assert_eq!(s.wallet.status().balance, 92 * XLM);
}

#[test]
fn limit_and_budget_hold() {
    let s = setup();
    // Over the per-payment limit: no proof exists.
    let p = s.policy.clone();
    assert!(zkpay::prove(
        &s.pk,
        &p,
        Fr::zero(),
        merchant_id(&strkey(&s.shop)),
        5 * XLM as u64 + 1,
        0,
        0,
        &mut ChaCha20Rng::seed_from_u64(1)
    )
    .is_err());

    for _ in 0..2 {
        let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, 5 * XLM);
        s.pay(1, &s.shop, 5 * XLM, &proof);
    }
    // 10 of 12 spent: 3 more would go over the budget, so no proof exists...
    assert!(zkpay::prove(
        &s.pk,
        &p,
        Fr::zero(),
        merchant_id(&strkey(&s.shop)),
        3 * XLM as u64,
        10 * XLM as u64,
        2,
        &mut ChaCha20Rng::seed_from_u64(1)
    )
    .is_err());
    // ...and a proof that pretends nothing was spent is refused on chain.
    let stale = s.prove_at(&s.wallet, 1, &s.policy, &s.shop, 3 * XLM, 0, 2);
    assert_eq!(
        s.rejected(1, &s.shop, 3 * XLM, &stale),
        Error::ProofRejected
    );
    // Exactly the rest of the budget is fine.
    let last = s.prove(&s.wallet, 1, &s.policy, &s.shop, 2 * XLM);
    s.pay(1, &s.shop, 2 * XLM, &last);
    assert_eq!(s.wallet.mandate(&1).spent, 12 * XLM);
}

#[test]
fn proof_is_bound_to_merchant_and_amount() {
    let s = setup();
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    assert_eq!(s.rejected(1, &s.cafe, XLM, &proof), Error::ProofRejected);
    assert_eq!(
        s.rejected(1, &s.stranger, XLM, &proof),
        Error::ProofRejected
    );
    assert_eq!(
        s.rejected(1, &s.shop, 2 * XLM, &proof),
        Error::ProofRejected
    );
    assert!(s
        .policy
        .check(merchant_id(&strkey(&s.stranger)), 1, 0)
        .is_err());
    s.pay(1, &s.shop, XLM, &proof);
}

#[test]
fn paused_wallet_and_inactive_mandates_cannot_pay() {
    let s = setup();
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);

    s.wallet.set_paused(&true);
    assert_eq!(s.rejected(1, &s.shop, XLM, &proof), Error::Paused);
    s.wallet.set_paused(&false);

    s.wallet.set_mandate_status(&1, &MandateStatus::Paused);
    assert_eq!(s.rejected(1, &s.shop, XLM, &proof), Error::MandateInactive);
    s.wallet.set_mandate_status(&1, &MandateStatus::Active);
    s.pay(1, &s.shop, XLM, &proof);

    s.wallet.revoke_mandate(&1);
    let next = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    assert_eq!(s.rejected(1, &s.shop, XLM, &next), Error::MandateInactive);

    let c = s.commitment(&s.policy);
    let id = s.wallet.create_mandate(&s.agent, &c, &T0, &(T0 + DAY));
    s.wallet.complete_mandate(&id);
    let proof = s.prove(&s.wallet, id, &s.policy, &s.shop, XLM);
    assert_eq!(s.rejected(id, &s.shop, XLM, &proof), Error::MandateInactive);
    assert_eq!(s.rejected(99, &s.shop, XLM, &proof), Error::NoMandate);
}

#[test]
fn mandate_window_is_enforced() {
    let s = setup();
    let c = s.commitment(&s.policy);
    let later = s
        .wallet
        .create_mandate(&s.agent, &c, &(T0 + 3_600), &(T0 + 7_200));
    let proof = s.prove(&s.wallet, later, &s.policy, &s.shop, XLM);
    assert_eq!(
        s.rejected(later, &s.shop, XLM, &proof),
        Error::MandateNotStarted
    );
    s.at(T0 + 3_600);
    s.pay(later, &s.shop, XLM, &proof);

    s.at(T0 + 7_200);
    let proof = s.prove(&s.wallet, later, &s.policy, &s.shop, XLM);
    assert_eq!(
        s.rejected(later, &s.shop, XLM, &proof),
        Error::MandateExpired
    );
    // The owner can extend a mandate that is not revoked or completed.
    s.wallet.set_mandate_window(&later, &(T0 + 10_000));
    s.pay(later, &s.shop, XLM, &proof);
}

#[test]
fn proof_for_one_wallet_fails_on_another() {
    let s = setup();
    // A second wallet with the same owner, token, verifier and the same policy file.
    let other_id = s.env.register(
        Wallet,
        (s.owner.clone(), s.token_id.clone(), s.verifier.clone()),
    );
    StellarAssetClient::new(&s.env, &s.token_id).mint(&other_id, &(100 * XLM));
    let other = WalletClient::new(leak(s.env.clone()), &other_id);
    other.create_mandate(&s.agent, &s.commitment(&s.policy), &T0, &(T0 + DAY));

    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    match other.try_pay(&1, &s.shop, &XLM, &s.fresh_ref(), &proof) {
        Err(Ok(e)) => assert_eq!(e, Error::ProofRejected),
        r => panic!("expected ProofRejected, got {:?}", r.map(|_| ())),
    }
    // The proof still works where it was made for.
    s.pay(1, &s.shop, XLM, &proof);
}

#[test]
fn proof_for_one_mandate_fails_on_another() {
    let s = setup();
    let id2 = s
        .wallet
        .create_mandate(&s.agent, &s.commitment(&s.policy), &T0, &(T0 + DAY));
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    assert_eq!(s.rejected(id2, &s.shop, XLM, &proof), Error::ProofRejected);
    s.pay(1, &s.shop, XLM, &proof);
}

#[test]
fn proofs_are_single_use_and_racing_payments_cannot_both_land() {
    let s = setup();
    // Two proofs built on the same mandate state, as two racing requests would be.
    let first = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    let second = s.prove(&s.wallet, 1, &s.policy, &s.cafe, XLM);
    s.pay(1, &s.shop, XLM, &first);
    assert_eq!(s.rejected(1, &s.cafe, XLM, &second), Error::ProofRejected);
    // Replaying the landed proof fails too.
    assert_eq!(s.rejected(1, &s.shop, XLM, &first), Error::ProofRejected);
    assert_eq!(s.wallet.mandate(&1).nonce, 1);
}

#[test]
fn new_policy_voids_old_proofs() {
    let s = setup();
    let old = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    let mut tighter = s.policy.clone();
    tighter.per_payment_limit = (XLM / 2) as u64;
    tighter.salt = Fr::from(100u64);
    s.wallet.replace_mandate_policy(&1, &s.commitment(&tighter));
    assert_eq!(s.rejected(1, &s.shop, XLM, &old), Error::ProofRejected);
    let ok = s.prove(&s.wallet, 1, &tighter, &s.shop, XLM / 2);
    s.pay(1, &s.shop, XLM / 2, &ok);
}

#[test]
fn mandate_transitions_follow_the_rules() {
    let s = setup();
    assert_eq!(
        s.wallet.try_set_mandate_status(&1, &MandateStatus::Active),
        Err(Ok(Error::BadTransition))
    );
    assert_eq!(
        s.wallet.try_set_mandate_status(&1, &MandateStatus::Revoked),
        Err(Ok(Error::BadTransition))
    );
    s.wallet.set_mandate_status(&1, &MandateStatus::Paused);
    assert_eq!(
        s.wallet.try_set_mandate_status(&1, &MandateStatus::Paused),
        Err(Ok(Error::BadTransition))
    );
    s.wallet.revoke_mandate(&1);
    assert_eq!(
        s.wallet.try_set_mandate_status(&1, &MandateStatus::Active),
        Err(Ok(Error::BadTransition))
    );
    assert_eq!(
        s.wallet.try_revoke_mandate(&1),
        Err(Ok(Error::BadTransition))
    );
    assert_eq!(
        s.wallet.try_complete_mandate(&1),
        Err(Ok(Error::BadTransition))
    );
    assert_eq!(
        s.wallet.try_set_mandate_window(&1, &(T0 + 2 * DAY)),
        Err(Ok(Error::BadTransition))
    );
    assert_eq!(
        s.wallet
            .try_replace_mandate_policy(&1, &s.commitment(&s.policy)),
        Err(Ok(Error::BadTransition))
    );
    assert_eq!(s.wallet.mandate(&1).status, MandateStatus::Revoked);

    let c = s.commitment(&s.policy);
    assert_eq!(
        s.wallet
            .try_create_mandate(&s.agent, &c, &(T0 + 10), &(T0 + 10)),
        Err(Ok(Error::BadWindow))
    );
    assert_eq!(
        s.wallet
            .try_create_mandate(&s.agent, &c, &(T0 - 20), &(T0 - 10)),
        Err(Ok(Error::BadWindow))
    );
    let too_big = BytesN::from_array(&s.env, &[0xff; 32]);
    assert_eq!(
        s.wallet
            .try_create_mandate(&s.agent, &too_big, &T0, &(T0 + DAY)),
        Err(Ok(Error::BadCommitment))
    );
    let id = s.wallet.create_mandate(&s.agent, &c, &T0, &(T0 + DAY));
    assert_eq!(
        s.wallet.try_set_mandate_window(&id, &T0),
        Err(Ok(Error::BadWindow))
    );
    assert_eq!(
        s.wallet.try_replace_mandate_policy(&id, &too_big),
        Err(Ok(Error::BadCommitment))
    );
    assert_eq!(s.wallet.status().mandates, 2);
}

#[test]
fn bad_amounts_rejected_before_verifying() {
    let s = setup();
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    assert_eq!(s.rejected(1, &s.shop, 0, &proof), Error::BadAmount);
    assert_eq!(s.rejected(1, &s.shop, -XLM, &proof), Error::BadAmount);
    assert_eq!(
        s.rejected(1, &s.shop, u64::MAX as i128 + 1, &proof),
        Error::BadAmount
    );
}

#[test]
fn paid_event_carries_reference_and_commitment() {
    use soroban_sdk::{testutils::Events as _, Event as _};
    let s = setup();
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    let reference = bytes(&s.env, [0xab; 32]);
    s.wallet.pay(&1, &s.shop, &XLM, &reference, &proof);
    // events() holds the last invocation only, so read it before other calls.
    let ours = s.env.events().all().filter_by_contract(&s.wallet.address);
    let expected = super::Paid {
        merchant: s.shop.clone(),
        mandate: 1,
        amount: XLM,
        spent: XLM,
        nonce: 0,
        reference: reference.clone(),
        commitment: s.commitment(&s.policy),
    }
    .to_xdr(&s.env, &s.wallet.address);
    assert_eq!(ours.events().last(), Some(&expected));
    assert!(s.wallet.reference_used(&reference));
}

#[test]
fn reused_reference_is_refused_before_money_moves() {
    let s = setup();
    let reference = bytes(&s.env, [0xcd; 32]);
    let first = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    s.wallet.pay(&1, &s.shop, &XLM, &reference, &first);
    let before = s.token.balance(&s.shop);
    let second = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    assert_eq!(
        s.wallet.try_pay(&1, &s.shop, &XLM, &reference, &second),
        Err(Ok(Error::ReferenceUsed))
    );
    assert_eq!(s.token.balance(&s.shop), before);
    s.pay(1, &s.shop, XLM, &second);
    assert_eq!(s.wallet.mandate(&1).nonce, 2);
}

#[test]
fn only_the_mandate_agent_pays_and_only_the_owner_manages() {
    let s = setup();
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    s.pay(1, &s.shop, XLM, &proof);
    assert_eq!(s.env.auths()[0].0, s.agent);

    let other_agent = Address::generate(&s.env);
    let id = s
        .wallet
        .create_mandate(&other_agent, &s.commitment(&s.policy), &T0, &(T0 + DAY));
    assert_eq!(s.env.auths()[0].0, s.owner);
    let proof = s.prove(&s.wallet, id, &s.policy, &s.shop, XLM);
    s.pay(id, &s.shop, XLM, &proof);
    assert_eq!(s.env.auths()[0].0, other_agent);

    s.wallet.set_mandate_status(&id, &MandateStatus::Paused);
    assert_eq!(s.env.auths()[0].0, s.owner);
    s.wallet.withdraw(&s.owner, &(10 * XLM));
    assert_eq!(s.env.auths()[0].0, s.owner);
    s.wallet.set_paused(&true);
    assert_eq!(s.env.auths()[0].0, s.owner);
    assert_eq!(s.token.balance(&s.owner), 10 * XLM);
    assert_eq!(
        s.wallet.try_withdraw(&s.owner, &0),
        Err(Ok(Error::BadWithdraw))
    );
}

#[test]
fn owner_change_needs_both_owners() {
    let s = setup();
    let next = Address::generate(&s.env);
    assert_eq!(s.wallet.try_accept_owner(), Err(Ok(Error::NoPendingOwner)));
    s.wallet.propose_owner(&next);
    assert_eq!(s.env.auths()[0].0, s.owner);
    assert_eq!(s.wallet.status().owner, s.owner);
    s.wallet.accept_owner();
    assert_eq!(s.env.auths()[0].0, next);
    let st = s.wallet.status();
    assert_eq!((st.owner, st.pending_owner), (next.clone(), None));
    s.wallet.set_paused(&true);
    assert_eq!(s.env.auths()[0].0, next);
}

#[test]
fn recovery_waits_for_the_delay_and_the_owner_can_cancel() {
    let s = setup();
    let guardian = Address::generate(&s.env);
    let new_owner = Address::generate(&s.env);
    assert_eq!(
        s.wallet.try_start_recovery(&new_owner),
        Err(Ok(Error::NoRecovery))
    );
    assert_eq!(
        s.wallet
            .try_set_recovery(&Some(guardian.clone()), &(MIN_RECOVERY_DELAY - 1)),
        Err(Ok(Error::BadDelay))
    );
    s.wallet
        .set_recovery(&Some(guardian.clone()), &MIN_RECOVERY_DELAY);

    // Start pauses payments.
    s.wallet.start_recovery(&new_owner);
    assert_eq!(s.env.auths()[0].0, guardian);
    assert!(s.wallet.status().paused);
    assert_eq!(
        s.wallet.try_start_recovery(&new_owner),
        Err(Ok(Error::RecoveryInProgress))
    );
    assert_eq!(
        s.wallet.try_finish_recovery(),
        Err(Ok(Error::RecoveryNotReady))
    );

    // The owner cancels.
    s.wallet.cancel_recovery();
    assert_eq!(s.env.auths()[0].0, s.owner);
    assert_eq!(
        (
            s.wallet.status().recovery_new_owner,
            s.wallet.status().recovery_eta
        ),
        (None, 0)
    );
    assert_eq!(s.wallet.try_finish_recovery(), Err(Ok(Error::NoRecovery)));

    // A second attempt goes through after the delay.
    s.wallet.start_recovery(&new_owner);
    s.at(T0 + MIN_RECOVERY_DELAY - 1);
    assert_eq!(
        s.wallet.try_finish_recovery(),
        Err(Ok(Error::RecoveryNotReady))
    );
    s.at(T0 + MIN_RECOVERY_DELAY);
    s.wallet.finish_recovery();
    assert_eq!(s.env.auths()[0].0, guardian);
    assert_eq!(s.wallet.status().owner, new_owner);

    // The new owner is in charge.
    s.wallet.set_paused(&false);
    assert_eq!(s.env.auths()[0].0, new_owner);

    // Removing the recovery address ends what it can do.
    s.wallet.set_recovery(&None, &0);
    assert_eq!(s.wallet.status().recovery, None);
    assert_eq!(
        s.wallet.try_start_recovery(&guardian),
        Err(Ok(Error::NoRecovery))
    );
}

#[test]
fn verifier_rejects_bad_inputs() {
    let s = setup();
    let v = VerifierClient::new(&s.env, &s.verifier);
    assert_eq!(v.input_count(), 6);
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    let vp = rua_verifier::Proof {
        a: proof.a.clone(),
        b: proof.b.clone(),
        c: proof.c.clone(),
    };
    let u = |b: BytesN<32>| U256::from_be_bytes(&s.env, &b.into());
    let commitment = u(s.commitment(&s.policy));
    let ctx = u(s.wallet.context(&1));
    let merchant = u(s.wallet.merchant_id(&s.shop));
    let zero = U256::from_u32(&s.env, 0);
    let good = vec![
        &s.env,
        commitment.clone(),
        ctx.clone(),
        merchant.clone(),
        U256::from_u128(&s.env, XLM as u128),
        zero.clone(),
        zero.clone(),
    ];
    assert!(v.verify(&vp, &good));
    assert!(!v.verify(&vp, &vec![&s.env, commitment.clone()]));
    let r = u(bytes(
        &s.env,
        [
            0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81,
            0x58, 0x5d, 0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93,
            0xf0, 0x00, 0x00, 0x01,
        ],
    ));
    let shifted = r.add(&U256::from_u128(&s.env, XLM as u128));
    assert!(!v.verify(
        &vp,
        &vec![
            &s.env,
            commitment,
            ctx,
            merchant,
            shifted,
            zero.clone(),
            zero
        ]
    ));
}

#[test]
fn payments_never_extend_wallet_or_verifier_lifetime() {
    use soroban_sdk::testutils::storage::Instance as _;
    // Regression: a payment once extended the verifier's code lifetime by
    // 500,000 ledgers and the agent paid about 15 XLM of storage rent.
    let s = setup();
    let wallet_id = s.wallet.address.clone();
    let ttl = |id: &Address| {
        s.env
            .as_contract(id, || s.env.storage().instance().get_ttl())
    };
    let (wallet_before, verifier_before) = (ttl(&wallet_id), ttl(&s.verifier));
    // The verifier starts near the minimum lifetime, so the old code would
    // have extended it here.
    assert!(verifier_before < 100_000);
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);
    s.pay(1, &s.shop, XLM, &proof);
    assert_eq!(s.token.balance(&s.shop), XLM);
    assert!(ttl(&wallet_id) <= wallet_before, "pay extended the wallet");
    assert!(
        ttl(&s.verifier) <= verifier_before,
        "verify extended the verifier"
    );
}

#[test]
fn direct_verify_and_refused_payments_extend_nothing() {
    use soroban_sdk::testutils::storage::Instance as _;
    let s = setup();
    let wallet_id = s.wallet.address.clone();
    let ttl = |id: &Address| {
        s.env
            .as_contract(id, || s.env.storage().instance().get_ttl())
    };
    let before = (ttl(&wallet_id), ttl(&s.verifier));
    let proof = s.prove(&s.wallet, 1, &s.policy, &s.shop, XLM);

    // Anyone can call verify() directly, with a good or a bad input list.
    let v = VerifierClient::new(&s.env, &s.verifier);
    let vp = rua_verifier::Proof {
        a: proof.a.clone(),
        b: proof.b.clone(),
        c: proof.c.clone(),
    };
    assert!(!v.verify(&vp, &vec![&s.env, U256::from_u32(&s.env, 1)]));

    assert_eq!(
        s.rejected(1, &s.stranger, XLM, &proof),
        Error::ProofRejected
    );
    s.wallet.set_paused(&true);
    let after_owner = (ttl(&wallet_id), ttl(&s.verifier));
    assert_eq!(s.rejected(1, &s.shop, XLM, &proof), Error::Paused);

    // The owner's call may extend the wallet. Nothing else moved.
    assert!(after_owner.1 <= before.1, "verify extended the verifier");
    assert_eq!((ttl(&wallet_id), ttl(&s.verifier)), after_owner);
    let m = s.wallet.mandate(&1);
    assert_eq!((m.spent, m.nonce), (0, 0));
    assert_eq!(s.wallet.status().balance, 100 * XLM);
}

#[test]
fn the_agent_cannot_perform_owner_or_recovery_actions() {
    let s = setup();
    let guardian = Address::generate(&s.env);
    let other = Address::generate(&s.env);
    let c = s.commitment(&s.policy);
    // State in which every call below would succeed with the right signer.
    s.wallet
        .set_recovery(&Some(guardian.clone()), &MIN_RECOVERY_DELAY);
    s.wallet.start_recovery(&other);
    s.wallet.propose_owner(&other);
    s.at(T0 + MIN_RECOVERY_DELAY);
    let before = (s.wallet.status().owner, s.wallet.mandate(&1));

    // Only the agent signs. A call with contract errors must fail in the
    // host (Err(Err)), not with one of those errors, so it is auth that
    // stopped it. set_paused and propose_owner have no contract errors.
    macro_rules! refused {
        ($fn_name:literal, $args:expr, $call:expr) => {
            refused!($fn_name, $args, $call, Err(Err(_)))
        };
        ($fn_name:literal, $args:expr, $call:expr, $failure:pat) => {{
            s.env.mock_auths(&[MockAuth {
                address: &s.agent,
                invoke: &MockAuthInvoke {
                    contract: &s.wallet.address,
                    fn_name: $fn_name,
                    args: $args.into_val(&s.env),
                    sub_invokes: &[],
                },
            }]);
            assert!(matches!($call, $failure), "{} was not refused", $fn_name);
        }};
    }
    let until = T0 + 2 * DAY;
    refused!(
        "create_mandate",
        (s.agent.clone(), c.clone(), T0, until),
        s.wallet.try_create_mandate(&s.agent, &c, &T0, &until)
    );
    refused!(
        "set_mandate_status",
        (1u32, MandateStatus::Paused),
        s.wallet.try_set_mandate_status(&1, &MandateStatus::Paused)
    );
    refused!("revoke_mandate", (1u32,), s.wallet.try_revoke_mandate(&1));
    refused!(
        "complete_mandate",
        (1u32,),
        s.wallet.try_complete_mandate(&1)
    );
    refused!(
        "set_mandate_window",
        (1u32, until),
        s.wallet.try_set_mandate_window(&1, &until)
    );
    refused!(
        "replace_mandate_policy",
        (1u32, c.clone()),
        s.wallet.try_replace_mandate_policy(&1, &c)
    );
    refused!(
        "set_paused",
        (false,),
        s.wallet.try_set_paused(&false),
        Err(Ok(_) | Err(_))
    );
    refused!(
        "withdraw",
        (s.agent.clone(), XLM),
        s.wallet.try_withdraw(&s.agent, &XLM)
    );
    refused!(
        "propose_owner",
        (s.agent.clone(),),
        s.wallet.try_propose_owner(&s.agent),
        Err(Ok(_) | Err(_))
    );
    refused!("accept_owner", (), s.wallet.try_accept_owner());
    refused!(
        "set_recovery",
        (Some(s.agent.clone()), MIN_RECOVERY_DELAY),
        s.wallet
            .try_set_recovery(&Some(s.agent.clone()), &MIN_RECOVERY_DELAY)
    );
    refused!("cancel_recovery", (), s.wallet.try_cancel_recovery());
    refused!(
        "start_recovery",
        (s.agent.clone(),),
        s.wallet.try_start_recovery(&s.agent)
    );
    refused!("finish_recovery", (), s.wallet.try_finish_recovery());

    s.env.mock_all_auths();
    assert_eq!((s.wallet.status().owner, s.wallet.mandate(&1)), before);
    assert_eq!(s.token.balance(&s.wallet.address), 100 * XLM);
}
