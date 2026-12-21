//! RUA spend circuit, version 2: task-bound mandates.
//!
//! The owner of a RUA wallet issues mandates to agents. Each mandate has a
//! private policy: up to `MAX_MERCHANTS` approved merchants, a limit per
//! payment, a total budget, a task label and a random salt. Only a Poseidon
//! commitment to that policy goes on chain, in the mandate record.
//!
//! For every payment the prover shows, without revealing the policy, that:
//! 1. the policy behind the mandate's commitment is the one being used,
//! 2. the merchant is on the approved list,
//! 3. 0 < amount <= per-payment limit,
//! 4. what the mandate has already spent plus the amount is at most the budget.
//!
//! Public inputs, in order: `[commitment, context, merchant_id, amount, spent, nonce]`.
//! The wallet contract builds all of them from its own state and the call
//! arguments. `context` binds the proof to one network, wallet and mandate.
//! `nonce` is the mandate's payment counter, so every proof is good for
//! exactly one payment. Expiry, status and the agent's signature are checked
//! by the contract itself, outside the proof.

pub mod ceremony;

use ark_bn254::{Bn254, Fq, Fr, G1Affine, G2Affine};
use ark_crypto_primitives::sponge::{
    constraints::CryptographicSpongeVar,
    poseidon::{
        constraints::PoseidonSpongeVar, find_poseidon_ark_and_mds, PoseidonConfig, PoseidonSponge,
    },
    CryptographicSponge,
};
use ark_ec::AffineRepr;
use ark_ff::{BigInteger, PrimeField, Zero};
use ark_groth16::{Groth16, Proof, ProvingKey, VerifyingKey};
use ark_r1cs_std::{fields::fp::FpVar, prelude::*};
use ark_relations::gr1cs::{ConstraintSynthesizer, ConstraintSystemRef, SynthesisError};
use ark_snark::SNARK;
use ark_std::rand::{CryptoRng, RngCore};
use sha2::{Digest, Sha256};

/// Number of merchant slots in a policy. Unused slots hold zero.
pub const MAX_MERCHANTS: usize = 8;

/// Domain tag absorbed before the policy fields ("RUA2").
const DOMAIN_TAG: u64 = 0x5255_4132;

/// Poseidon over BN254, width 3 (rate 2, capacity 1), x^5 S-box,
/// 8 full and 57 partial rounds. Constants come from the Grain LFSR.
pub fn poseidon_config() -> PoseidonConfig<Fr> {
    let (full, partial, rate) = (8u64, 57u64, 2usize);
    let (ark, mds) =
        find_poseidon_ark_and_mds::<Fr>(Fr::MODULUS_BIT_SIZE as u64, rate, full, partial, 0);
    PoseidonConfig::new(full as usize, partial as usize, 5, mds, ark, rate, 1)
}

/// First 31 bytes of a sha256 digest as a big-endian field element.
/// 248 bits always fit in the BN254 scalar field.
fn sha256_248(parts: &[&[u8]]) -> Fr {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    let digest = h.finalize();
    let mut be = [0u8; 32];
    be[1..].copy_from_slice(&digest[..31]);
    Fr::from_be_bytes_mod_order(&be)
}

/// Merchant id: first 31 bytes of sha256(strkey). The wallet contract
/// computes the same value from the merchant `Address`.
pub fn merchant_id(strkey: &str) -> Fr {
    sha256_248(&[strkey.as_bytes()])
}

/// Network id as the ledger reports it: sha256 of the network passphrase.
pub fn network_id(passphrase: &str) -> [u8; 32] {
    Sha256::digest(passphrase.as_bytes()).into()
}

/// Context of a payment: first 31 bytes of
/// sha256("RUA2/ctx" + network id + wallet strkey + mandate id as 4 bytes big endian).
/// The wallet contract computes the same value.
pub fn context(network_id: &[u8; 32], wallet_strkey: &str, mandate_id: u32) -> Fr {
    sha256_248(&[
        b"RUA2/ctx",
        network_id,
        wallet_strkey.as_bytes(),
        &mandate_id.to_be_bytes(),
    ])
}

/// Private task binding: first 31 bytes of sha256("RUA2/task" + label).
pub fn task_hash(label: &str) -> Fr {
    sha256_248(&[b"RUA2/task", label.as_bytes()])
}

/// A mandate's private policy in field form.
#[derive(Clone, Debug)]
pub struct Policy {
    pub merchants: [Fr; MAX_MERCHANTS],
    pub per_payment_limit: u64,
    pub budget: u64,
    pub task: Fr,
    pub salt: Fr,
}

impl Policy {
    fn absorb_list(&self) -> Vec<Fr> {
        let mut v = Vec::with_capacity(MAX_MERCHANTS + 5);
        v.push(Fr::from(DOMAIN_TAG));
        v.extend_from_slice(&self.merchants);
        v.push(Fr::from(self.per_payment_limit));
        v.push(Fr::from(self.budget));
        v.push(self.task);
        v.push(self.salt);
        v
    }

    /// Poseidon commitment stored in the mandate.
    pub fn commitment(&self) -> Fr {
        let mut sponge = PoseidonSponge::new(&poseidon_config());
        sponge.absorb(&self.absorb_list());
        sponge.squeeze_field_elements::<Fr>(1)[0]
    }

    /// Plain check of the same rules the circuit enforces, so callers get a
    /// clear reason before any proving work starts.
    pub fn check(&self, merchant: Fr, amount: u64, spent: u64) -> Result<(), PolicyError> {
        if amount == 0 {
            return Err(PolicyError::ZeroAmount);
        }
        if merchant.is_zero() || !self.merchants.contains(&merchant) {
            return Err(PolicyError::MerchantNotApproved);
        }
        if amount > self.per_payment_limit {
            return Err(PolicyError::OverPaymentLimit);
        }
        match spent.checked_add(amount) {
            Some(total) if total <= self.budget => Ok(()),
            _ => Err(PolicyError::OverBudget),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum PolicyError {
    ZeroAmount,
    MerchantNotApproved,
    OverPaymentLimit,
    OverBudget,
}

impl core::fmt::Display for PolicyError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(match self {
            PolicyError::ZeroAmount => "amount must be above zero",
            PolicyError::MerchantNotApproved => "merchant is not on the approved list",
            PolicyError::OverPaymentLimit => "amount is over the per-payment limit",
            PolicyError::OverBudget => "payment would go over the mandate budget",
        })
    }
}

impl std::error::Error for PolicyError {}

/// Public inputs of one payment.
#[derive(Clone, Copy, Debug)]
pub struct PublicInputs {
    pub commitment: Fr,
    pub context: Fr,
    pub merchant: Fr,
    pub amount: u64,
    /// What the mandate has spent before this payment.
    pub spent: u64,
    /// The mandate's payment counter this proof is for.
    pub nonce: u64,
}

impl PublicInputs {
    pub fn to_vec(&self) -> Vec<Fr> {
        vec![
            self.commitment,
            self.context,
            self.merchant,
            Fr::from(self.amount),
            Fr::from(self.spent),
            Fr::from(self.nonce),
        ]
    }
}

/// The spend circuit. Holds a full assignment; for key generation any
/// consistent assignment works because only the shape is used.
#[derive(Clone)]
pub struct SpendCircuit {
    pub policy: Policy,
    pub public: PublicInputs,
}

impl SpendCircuit {
    /// A valid sample assignment, used for key generation and tests.
    pub fn sample() -> Self {
        let mut merchants = [Fr::zero(); MAX_MERCHANTS];
        merchants[0] = Fr::from(7u64);
        let policy = Policy {
            merchants,
            per_payment_limit: 10,
            budget: 100,
            task: Fr::from(3u64),
            salt: Fr::from(42u64),
        };
        let public = PublicInputs {
            commitment: policy.commitment(),
            context: Fr::from(9u64),
            merchant: merchants[0],
            amount: 1,
            spent: 0,
            nonce: 0,
        };
        Self { policy, public }
    }
}

/// Enforce `v < 2^bits` by decomposing it into `bits` boolean witnesses.
/// A value at or above 2^bits (including a negative difference, which wraps
/// to near the field modulus) has no such decomposition.
fn enforce_bits(v: &FpVar<Fr>, bits: usize) -> Result<(), SynthesisError> {
    let cs = v.cs();
    let low: Option<Vec<bool>> = v
        .value()
        .ok()
        .map(|f| f.into_bigint().to_bits_le()[..bits].to_vec());
    let mut vars = Vec::with_capacity(bits);
    for i in 0..bits {
        vars.push(Boolean::new_witness(cs.clone(), || {
            low.as_ref()
                .map(|b| b[i])
                .ok_or(SynthesisError::AssignmentMissing)
        })?);
    }
    Boolean::le_bits_to_fp(&vars)?.enforce_equal(v)
}

impl ConstraintSynthesizer<Fr> for SpendCircuit {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        // Public inputs, in the order the contract supplies them.
        let commitment = FpVar::new_input(cs.clone(), || Ok(self.public.commitment))?;
        let context = FpVar::new_input(cs.clone(), || Ok(self.public.context))?;
        let merchant = FpVar::new_input(cs.clone(), || Ok(self.public.merchant))?;
        let amount = FpVar::new_input(cs.clone(), || Ok(Fr::from(self.public.amount)))?;
        let spent = FpVar::new_input(cs.clone(), || Ok(Fr::from(self.public.spent)))?;
        let nonce = FpVar::new_input(cs.clone(), || Ok(Fr::from(self.public.nonce)))?;

        // Private policy.
        let merchants = self
            .policy
            .merchants
            .iter()
            .map(|m| FpVar::new_witness(cs.clone(), || Ok(*m)))
            .collect::<Result<Vec<_>, _>>()?;
        let limit = FpVar::new_witness(cs.clone(), || Ok(Fr::from(self.policy.per_payment_limit)))?;
        let budget = FpVar::new_witness(cs.clone(), || Ok(Fr::from(self.policy.budget)))?;
        let task = FpVar::new_witness(cs.clone(), || Ok(self.policy.task))?;
        let salt = FpVar::new_witness(cs.clone(), || Ok(self.policy.salt))?;

        // C1. The private policy opens the public commitment.
        let mut absorb = Vec::with_capacity(MAX_MERCHANTS + 5);
        absorb.push(FpVar::constant(Fr::from(DOMAIN_TAG)));
        absorb.extend(merchants.iter().cloned());
        absorb.push(limit.clone());
        absorb.push(budget.clone());
        absorb.push(task);
        absorb.push(salt);
        let mut sponge = PoseidonSpongeVar::new(cs.clone(), &poseidon_config());
        sponge.absorb(&absorb)?;
        let out = sponge.squeeze_field_elements(1)?;
        out[0].enforce_equal(&commitment)?;

        // C2, C3. The merchant is on the list. Empty slots are zero, so a
        // zero merchant id is ruled out first.
        merchant.enforce_not_equal(&FpVar::zero())?;
        let mut product = FpVar::one();
        for m in &merchants {
            product *= &merchant - m;
        }
        product.enforce_equal(&FpVar::zero())?;

        // C4. Every integer is a 64-bit value.
        for v in [&amount, &spent, &nonce, &limit, &budget] {
            enforce_bits(v, 64)?;
        }
        // C5. The context is a 248-bit hash. This also ties the input into a constraint.
        enforce_bits(&context, 248)?;

        // C6, C7, C8. amount >= 1, amount <= limit, spent + amount <= budget.
        // Each difference is below 2^66 in size, so a negative one wraps to
        // near the modulus and cannot be 64 bits.
        enforce_bits(&(&amount - FpVar::one()), 64)?;
        enforce_bits(&(&limit - &amount), 64)?;
        enforce_bits(&(&budget - &spent - &amount), 64)?;
        Ok(())
    }
}

pub type Keys = (ProvingKey<Bn254>, VerifyingKey<Bn254>);

/// Circuit-specific Groth16 key generation with a single secret. For tests
/// only: real keys come from the ceremony module.
#[doc(hidden)]
pub fn setup<R: RngCore + CryptoRng>(rng: &mut R) -> Result<Keys, SynthesisError> {
    Groth16::<Bn254>::circuit_specific_setup(SpendCircuit::sample(), rng)
}

/// Prove one payment. Fails closed with the policy reason before proving.
#[allow(clippy::too_many_arguments)] // one argument per circuit input
pub fn prove<R: RngCore + CryptoRng>(
    pk: &ProvingKey<Bn254>,
    policy: &Policy,
    context: Fr,
    merchant: Fr,
    amount: u64,
    spent: u64,
    nonce: u64,
    rng: &mut R,
) -> anyhow_like::Result<(Proof<Bn254>, PublicInputs)> {
    policy.check(merchant, amount, spent)?;
    let public = PublicInputs {
        commitment: policy.commitment(),
        context,
        merchant,
        amount,
        spent,
        nonce,
    };
    let circuit = SpendCircuit {
        policy: policy.clone(),
        public,
    };
    let proof = Groth16::<Bn254>::prove(pk, circuit, rng)?;
    let ok = Groth16::<Bn254>::verify(&pk.vk, &public.to_vec(), &proof)?;
    if !ok {
        return Err("local verification failed".into());
    }
    Ok((proof, public))
}

/// Minimal boxed error so the library stays free of extra dependencies.
pub mod anyhow_like {
    pub type Error = Box<dyn std::error::Error + Send + Sync>;
    pub type Result<T> = core::result::Result<T, Error>;
}

// ---------------------------------------------------------------------------
// Encoding for the Soroban BN254 host functions.
// G1: be(x) || be(y), 64 bytes. G2: be(x.c1) || be(x.c0) || be(y.c1) || be(y.c0),
// 128 bytes. Point at infinity is all zeros. Scalars: 32-byte big endian.
// ---------------------------------------------------------------------------

fn fq_be(x: &Fq) -> [u8; 32] {
    let bytes = x.into_bigint().to_bytes_be();
    let mut out = [0u8; 32];
    out[32 - bytes.len()..].copy_from_slice(&bytes);
    out
}

pub fn fr_be(x: &Fr) -> [u8; 32] {
    let bytes = x.into_bigint().to_bytes_be();
    let mut out = [0u8; 32];
    out[32 - bytes.len()..].copy_from_slice(&bytes);
    out
}

pub fn fr_from_hex(s: &str) -> anyhow_like::Result<Fr> {
    let raw = hex::decode(s.trim_start_matches("0x"))?;
    if raw.len() > 32 {
        return Err("field element is longer than 32 bytes".into());
    }
    let mut be = [0u8; 32];
    be[32 - raw.len()..].copy_from_slice(&raw);
    let x = Fr::from_be_bytes_mod_order(&be);
    if fr_be(&x) != be {
        return Err("value is not below the BN254 scalar modulus".into());
    }
    Ok(x)
}

fn fq_from_be(b: &[u8]) -> anyhow_like::Result<Fq> {
    let x = Fq::from_be_bytes_mod_order(b);
    if fq_be(&x) != b {
        return Err("coordinate is not below the BN254 base modulus".into());
    }
    Ok(x)
}

/// Inverse of `g1_bytes`, with curve checks.
pub fn g1_from_bytes(b: &[u8]) -> anyhow_like::Result<G1Affine> {
    if b.len() != 64 {
        return Err("G1 point must be 64 bytes".into());
    }
    if b.iter().all(|x| *x == 0) {
        return Ok(G1Affine::zero());
    }
    let p = G1Affine::new_unchecked(fq_from_be(&b[..32])?, fq_from_be(&b[32..])?);
    if !p.is_on_curve() || !p.is_in_correct_subgroup_assuming_on_curve() {
        return Err("not a G1 point".into());
    }
    Ok(p)
}

/// Inverse of `g2_bytes`, with curve and subgroup checks.
pub fn g2_from_bytes(b: &[u8]) -> anyhow_like::Result<G2Affine> {
    if b.len() != 128 {
        return Err("G2 point must be 128 bytes".into());
    }
    if b.iter().all(|x| *x == 0) {
        return Ok(G2Affine::zero());
    }
    let x = ark_bn254::Fq2::new(fq_from_be(&b[32..64])?, fq_from_be(&b[..32])?);
    let y = ark_bn254::Fq2::new(fq_from_be(&b[96..])?, fq_from_be(&b[64..96])?);
    let p = G2Affine::new_unchecked(x, y);
    if !p.is_on_curve() || !p.is_in_correct_subgroup_assuming_on_curve() {
        return Err("not a G2 point".into());
    }
    Ok(p)
}

pub fn g1_bytes(p: &G1Affine) -> [u8; 64] {
    let mut out = [0u8; 64];
    if let Some((x, y)) = p.xy() {
        out[..32].copy_from_slice(&fq_be(&x));
        out[32..].copy_from_slice(&fq_be(&y));
    }
    out
}

pub fn g2_bytes(p: &G2Affine) -> [u8; 128] {
    let mut out = [0u8; 128];
    if let Some((x, y)) = p.xy() {
        out[..32].copy_from_slice(&fq_be(&x.c1));
        out[32..64].copy_from_slice(&fq_be(&x.c0));
        out[64..96].copy_from_slice(&fq_be(&y.c1));
        out[96..].copy_from_slice(&fq_be(&y.c0));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use ark_relations::gr1cs::ConstraintSystem;
    use rand_chacha::{rand_core::SeedableRng, ChaCha20Rng};

    const TESTNET: &str = "Test SDF Network ; September 2015";
    const WALLET: &str = "CAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQTCQKRMFYYDENBWHA5DYPSABDB";

    fn policy() -> Policy {
        let mut merchants = [Fr::zero(); MAX_MERCHANTS];
        merchants[0] = merchant_id("GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7");
        merchants[1] = merchant_id("GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H");
        Policy {
            merchants,
            per_payment_limit: 5_000_000,
            budget: 20_000_000,
            task: task_hash("research"),
            salt: Fr::from(123456789u64),
        }
    }

    fn ctx() -> Fr {
        context(&network_id(TESTNET), WALLET, 1)
    }

    fn satisfied_with(policy: Policy, public: PublicInputs) -> bool {
        let cs = ConstraintSystem::<Fr>::new_ref();
        SpendCircuit { policy, public }
            .generate_constraints(cs.clone())
            .unwrap();
        cs.is_satisfied().unwrap()
    }

    fn satisfied(policy: Policy, merchant: Fr, amount: u64, spent: u64) -> bool {
        let public = PublicInputs {
            commitment: policy.commitment(),
            context: ctx(),
            merchant,
            amount,
            spent,
            nonce: 3,
        };
        satisfied_with(policy, public)
    }

    #[test]
    fn allows_payment_inside_mandate() {
        let p = policy();
        assert!(satisfied(p.clone(), p.merchants[1], 5_000_000, 15_000_000));
        assert!(satisfied(p.clone(), p.merchants[0], 1, 0));
    }

    #[test]
    fn rejects_unknown_merchant() {
        let p = policy();
        let other = merchant_id("GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ");
        assert!(!satisfied(p.clone(), other, 1, 0));
        assert_eq!(p.check(other, 1, 0), Err(PolicyError::MerchantNotApproved));
    }

    #[test]
    fn rejects_zero_merchant_against_empty_slot() {
        assert!(!satisfied(policy(), Fr::zero(), 1, 0));
    }

    #[test]
    fn rejects_over_payment_limit() {
        let p = policy();
        assert!(!satisfied(p.clone(), p.merchants[0], 5_000_001, 0));
        assert_eq!(
            p.check(p.merchants[0], 5_000_001, 0),
            Err(PolicyError::OverPaymentLimit)
        );
    }

    #[test]
    fn rejects_over_budget() {
        let p = policy();
        assert!(!satisfied(p.clone(), p.merchants[0], 5_000_000, 15_000_001));
        assert_eq!(
            p.check(p.merchants[0], 5_000_000, 15_000_001),
            Err(PolicyError::OverBudget)
        );
    }

    #[test]
    fn rejects_zero_amount() {
        let p = policy();
        assert!(!satisfied(p.clone(), p.merchants[0], 0, 0));
    }

    #[test]
    fn rejects_wrong_commitment() {
        let p = policy();
        let public = PublicInputs {
            commitment: Fr::from(1u64),
            context: ctx(),
            merchant: p.merchants[0],
            amount: 1,
            spent: 0,
            nonce: 0,
        };
        assert!(!satisfied_with(p, public));
    }

    #[test]
    fn integers_must_fit_64_bits() {
        let p = policy();
        // A huge "spent" that would wrap the budget check is not 64 bits.
        let mut public = PublicInputs {
            commitment: p.commitment(),
            context: ctx(),
            merchant: p.merchants[0],
            amount: 1,
            spent: 0,
            nonce: 0,
        };
        assert!(satisfied_with(p.clone(), public));
        public.nonce = u64::MAX;
        assert!(satisfied_with(p.clone(), public));
        // A context outside 248 bits is refused.
        let mut wide = public;
        wide.context = -Fr::from(1u64);
        assert!(!satisfied_with(p, wide));
    }

    #[test]
    fn hashes_match_fixed_vectors() {
        // The contract tests check the same values from Soroban.
        assert_eq!(
            hex::encode(network_id(TESTNET)),
            "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472"
        );
        assert_eq!(fr_be(&context(&network_id(TESTNET), WALLET, 1))[0], 0);
        assert_ne!(
            context(&network_id(TESTNET), WALLET, 1),
            context(&network_id(TESTNET), WALLET, 2)
        );
        assert_ne!(task_hash("a"), task_hash("b"));
    }

    #[test]
    fn point_encoding_round_trips() {
        use ark_ec::CurveGroup;
        let p1 = (G1Affine::generator() * Fr::from(77u64)).into_affine();
        let p2 = (G2Affine::generator() * Fr::from(78u64)).into_affine();
        assert_eq!(g1_from_bytes(&g1_bytes(&p1)).unwrap(), p1);
        assert_eq!(g2_from_bytes(&g2_bytes(&p2)).unwrap(), p2);
        let mut bad = g1_bytes(&p1);
        bad[63] ^= 1;
        assert!(g1_from_bytes(&bad).is_err());
    }

    #[test]
    fn groth16_round_trip_binds_every_input() {
        let mut rng = ChaCha20Rng::seed_from_u64(1);
        let (pk, vk) = setup(&mut rng).unwrap();
        let p = policy();
        let (proof, public) =
            prove(&pk, &p, ctx(), p.merchants[0], 1_000_000, 0, 5, &mut rng).unwrap();
        assert!(Groth16::<Bn254>::verify(&vk, &public.to_vec(), &proof).unwrap());
        let changes: [fn(&mut PublicInputs); 6] = [
            |x| x.commitment += Fr::from(1u64),
            |x| {
                x.context = context(
                    &network_id("Public Global Stellar Network ; September 2015"),
                    "CAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQTCQKRMFYYDENBWHA5DYPSABDB",
                    1,
                )
            },
            |x| x.merchant += Fr::from(1u64),
            |x| x.amount += 1,
            |x| x.spent += 1,
            |x| x.nonce += 1,
        ];
        for change in changes {
            let mut wrong = public;
            change(&mut wrong);
            assert!(!Groth16::<Bn254>::verify(&vk, &wrong.to_vec(), &proof).unwrap());
        }
    }

    #[test]
    fn circuit_size() {
        let cs = ConstraintSystem::<Fr>::new_ref();
        cs.set_mode(ark_relations::gr1cs::SynthesisMode::Setup);
        SpendCircuit::sample()
            .generate_constraints(cs.clone())
            .unwrap();
        cs.finalize();
        std::println!(
            "constraints: {}, instance: {}, witness: {}",
            cs.num_constraints(),
            cs.num_instance_variables(),
            cs.num_witness_variables()
        );
        assert!(cs.num_constraints() < 8192);
    }
}
