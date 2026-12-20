//! RUA spend circuit.
//!
//! The owner of a RUA wallet writes a private spending policy: up to
//! `MAX_MERCHANTS` approved merchants, a cap per payment, a cap per day and a
//! random salt. Only a Poseidon commitment to that policy goes on chain.
//!
//! For every payment the agent proves, without revealing the policy, that:
//! 1. the policy behind the on-chain commitment is the one it is using,
//! 2. the merchant it pays is on the approved list,
//! 3. the amount is at most the per-payment cap,
//! 4. what was already spent today plus the amount is at most the daily cap.
//!
//! Public inputs, in order: `[commitment, merchant_id, amount, spent_today, nonce]`.
//! The wallet contract builds all of them from its own state and the call
//! arguments. `nonce` is the wallet's payment counter, so every proof is good
//! for exactly one payment: it cannot be replayed, held back for later, or
//! used for another merchant, amount or day total.

pub mod ceremony;

use ark_bn254::{Bn254, Fq, Fr, G1Affine, G2Affine};
use ark_crypto_primitives::sponge::{
    constraints::CryptographicSpongeVar,
    poseidon::{constraints::PoseidonSpongeVar, find_poseidon_ark_and_mds, PoseidonConfig, PoseidonSponge},
    CryptographicSponge,
};
use ark_ec::AffineRepr;
use ark_ff::{BigInteger, PrimeField, Zero};
use ark_groth16::{Groth16, Proof, ProvingKey, VerifyingKey};
use ark_r1cs_std::{fields::fp::FpVar, prelude::*};
use ark_relations::gr1cs::{ConstraintSynthesizer, ConstraintSystemRef, SynthesisError};
use ark_snark::SNARK;
use ark_std::rand::{CryptoRng, RngCore};
use core::cmp::Ordering;
use sha2::{Digest, Sha256};

/// Number of merchant slots in a policy. Unused slots hold zero.
pub const MAX_MERCHANTS: usize = 8;

/// Domain tag absorbed before the policy fields ("RUA1").
const DOMAIN_TAG: u64 = 0x5255_4131;

/// Poseidon over BN254, width 3 (rate 2, capacity 1), x^5 S-box,
/// 8 full and 57 partial rounds. Constants come from the Grain LFSR.
pub fn poseidon_config() -> PoseidonConfig<Fr> {
    let (full, partial, rate) = (8u64, 57u64, 2usize);
    let (ark, mds) = find_poseidon_ark_and_mds::<Fr>(Fr::MODULUS_BIT_SIZE as u64, rate, full, partial, 0);
    PoseidonConfig::new(full as usize, partial as usize, 5, mds, ark, rate, 1)
}

/// Merchant id: the first 31 bytes of sha256(strkey), read as a big-endian
/// integer. 248 bits always fit in the BN254 scalar field. The wallet
/// contract computes the same value from the merchant `Address`.
pub fn merchant_id(strkey: &str) -> Fr {
    let digest = Sha256::digest(strkey.as_bytes());
    let mut be = [0u8; 32];
    be[1..].copy_from_slice(&digest[..31]);
    Fr::from_be_bytes_mod_order(&be)
}

/// A spending policy in field form.
#[derive(Clone, Debug)]
pub struct Policy {
    pub merchants: [Fr; MAX_MERCHANTS],
    pub per_payment_cap: u64,
    pub daily_cap: u64,
    pub salt: Fr,
}

impl Policy {
    fn absorb_list(&self) -> Vec<Fr> {
        let mut v = Vec::with_capacity(MAX_MERCHANTS + 4);
        v.push(Fr::from(DOMAIN_TAG));
        v.extend_from_slice(&self.merchants);
        v.push(Fr::from(self.per_payment_cap));
        v.push(Fr::from(self.daily_cap));
        v.push(self.salt);
        v
    }

    /// Poseidon commitment stored on chain.
    pub fn commitment(&self) -> Fr {
        let mut sponge = PoseidonSponge::new(&poseidon_config());
        sponge.absorb(&self.absorb_list());
        sponge.squeeze_field_elements::<Fr>(1)[0]
    }

    /// Plain check of the same rules the circuit enforces, so callers get a
    /// clear reason before any proving work starts.
    pub fn check(&self, merchant: Fr, amount: u64, spent_today: u64) -> Result<(), PolicyError> {
        if amount == 0 {
            return Err(PolicyError::ZeroAmount);
        }
        if merchant.is_zero() || !self.merchants.contains(&merchant) {
            return Err(PolicyError::MerchantNotApproved);
        }
        if amount > self.per_payment_cap {
            return Err(PolicyError::OverPaymentCap);
        }
        match spent_today.checked_add(amount) {
            Some(total) if total <= self.daily_cap => Ok(()),
            _ => Err(PolicyError::OverDailyCap),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum PolicyError {
    ZeroAmount,
    MerchantNotApproved,
    OverPaymentCap,
    OverDailyCap,
}

impl core::fmt::Display for PolicyError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(match self {
            PolicyError::ZeroAmount => "amount must be above zero",
            PolicyError::MerchantNotApproved => "merchant is not on the approved list",
            PolicyError::OverPaymentCap => "amount is over the per-payment cap",
            PolicyError::OverDailyCap => "payment would go over the daily cap",
        })
    }
}

impl std::error::Error for PolicyError {}

/// Public inputs of one payment.
#[derive(Clone, Copy, Debug)]
pub struct PublicInputs {
    pub commitment: Fr,
    pub merchant: Fr,
    pub amount: u64,
    pub spent_today: u64,
    /// Wallet payment counter this proof is for.
    pub nonce: u64,
}

impl PublicInputs {
    pub fn to_vec(&self) -> Vec<Fr> {
        vec![self.commitment, self.merchant, Fr::from(self.amount), Fr::from(self.spent_today), Fr::from(self.nonce)]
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
        let policy = Policy { merchants, per_payment_cap: 10, daily_cap: 100, salt: Fr::from(42u64) };
        let public = PublicInputs { commitment: policy.commitment(), merchant: merchants[0], amount: 1, spent_today: 0, nonce: 0 };
        Self { policy, public }
    }
}

impl ConstraintSynthesizer<Fr> for SpendCircuit {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        // Public inputs, in the order the contract supplies them.
        let commitment = FpVar::new_input(cs.clone(), || Ok(self.public.commitment))?;
        let merchant = FpVar::new_input(cs.clone(), || Ok(self.public.merchant))?;
        let amount = FpVar::new_input(cs.clone(), || Ok(Fr::from(self.public.amount)))?;
        let spent = FpVar::new_input(cs.clone(), || Ok(Fr::from(self.public.spent_today)))?;
        // Bound by the proof as a public input; no other rule depends on it.
        let nonce = FpVar::new_input(cs.clone(), || Ok(Fr::from(self.public.nonce)))?;
        nonce.enforce_cmp(&FpVar::constant(Fr::from(u64::MAX)), Ordering::Less, true)?;

        // Private policy.
        let merchants = self
            .policy
            .merchants
            .iter()
            .map(|m| FpVar::new_witness(cs.clone(), || Ok(*m)))
            .collect::<Result<Vec<_>, _>>()?;
        let per_payment_cap = FpVar::new_witness(cs.clone(), || Ok(Fr::from(self.policy.per_payment_cap)))?;
        let daily_cap = FpVar::new_witness(cs.clone(), || Ok(Fr::from(self.policy.daily_cap)))?;
        let salt = FpVar::new_witness(cs.clone(), || Ok(self.policy.salt))?;

        // 1. The private policy opens the public commitment.
        let mut absorb = Vec::with_capacity(MAX_MERCHANTS + 4);
        absorb.push(FpVar::constant(Fr::from(DOMAIN_TAG)));
        absorb.extend(merchants.iter().cloned());
        absorb.push(per_payment_cap.clone());
        absorb.push(daily_cap.clone());
        absorb.push(salt);
        let mut sponge = PoseidonSpongeVar::new(cs.clone(), &poseidon_config());
        sponge.absorb(&absorb)?;
        let out = sponge.squeeze_field_elements(1)?;
        out[0].enforce_equal(&commitment)?;

        // 2. The merchant is on the list. Empty slots are zero, so a zero
        //    merchant id is ruled out first.
        merchant.enforce_not_equal(&FpVar::zero())?;
        let mut product = FpVar::one();
        for m in &merchants {
            product *= &merchant - m;
        }
        product.enforce_equal(&FpVar::zero())?;

        // 3. amount > 0 and amount <= per-payment cap.
        amount.enforce_cmp(&FpVar::zero(), Ordering::Greater, false)?;
        amount.enforce_cmp(&per_payment_cap, Ordering::Less, true)?;

        // 4. spent_today + amount <= daily cap.
        let total = &spent + &amount;
        total.enforce_cmp(&daily_cap, Ordering::Less, true)?;
        Ok(())
    }
}

pub type Keys = (ProvingKey<Bn254>, VerifyingKey<Bn254>);

/// Circuit-specific Groth16 key generation.
pub fn setup<R: RngCore + CryptoRng>(rng: &mut R) -> Result<Keys, SynthesisError> {
    Groth16::<Bn254>::circuit_specific_setup(SpendCircuit::sample(), rng)
}

/// Prove one payment. Fails closed with the policy reason before proving.
pub fn prove<R: RngCore + CryptoRng>(
    pk: &ProvingKey<Bn254>,
    policy: &Policy,
    merchant: Fr,
    amount: u64,
    spent_today: u64,
    nonce: u64,
    rng: &mut R,
) -> anyhow_like::Result<(Proof<Bn254>, PublicInputs)> {
    policy.check(merchant, amount, spent_today)?;
    let public = PublicInputs { commitment: policy.commitment(), merchant, amount, spent_today, nonce };
    let circuit = SpendCircuit { policy: policy.clone(), public };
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

    fn policy() -> Policy {
        let mut merchants = [Fr::zero(); MAX_MERCHANTS];
        merchants[0] = merchant_id("GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7");
        merchants[1] = merchant_id("GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H");
        Policy { merchants, per_payment_cap: 5_000_000, daily_cap: 20_000_000, salt: Fr::from(123456789u64) }
    }

    fn satisfied(policy: Policy, merchant: Fr, amount: u64, spent: u64) -> bool {
        let cs = ConstraintSystem::<Fr>::new_ref();
        let public = PublicInputs { commitment: policy.commitment(), merchant, amount, spent_today: spent, nonce: 3 };
        SpendCircuit { policy, public }.generate_constraints(cs.clone()).unwrap();
        cs.is_satisfied().unwrap()
    }

    #[test]
    fn allows_payment_inside_policy() {
        let p = policy();
        assert!(satisfied(p.clone(), p.merchants[1], 5_000_000, 15_000_000));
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
    fn rejects_over_payment_cap() {
        let p = policy();
        assert!(!satisfied(p.clone(), p.merchants[0], 5_000_001, 0));
    }

    #[test]
    fn rejects_over_daily_cap() {
        let p = policy();
        assert!(!satisfied(p.clone(), p.merchants[0], 5_000_000, 15_000_001));
    }

    #[test]
    fn rejects_zero_amount() {
        let p = policy();
        assert!(!satisfied(p.clone(), p.merchants[0], 0, 0));
    }

    #[test]
    fn rejects_wrong_commitment() {
        let p = policy();
        let cs = ConstraintSystem::<Fr>::new_ref();
        let public = PublicInputs { commitment: Fr::from(1u64), merchant: p.merchants[0], amount: 1, spent_today: 0, nonce: 0 };
        SpendCircuit { policy: p, public }.generate_constraints(cs.clone()).unwrap();
        assert!(!cs.is_satisfied().unwrap());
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
    fn groth16_round_trip() {
        let mut rng = ChaCha20Rng::seed_from_u64(1);
        let (pk, vk) = setup(&mut rng).unwrap();
        let p = policy();
        let (proof, public) = prove(&pk, &p, p.merchants[0], 1_000_000, 0, 5, &mut rng).unwrap();
        assert!(Groth16::<Bn254>::verify(&vk, &public.to_vec(), &proof).unwrap());
        // Same proof, different amount: must fail.
        let mut wrong = public;
        wrong.amount = 2_000_000;
        assert!(!Groth16::<Bn254>::verify(&vk, &wrong.to_vec(), &proof).unwrap());
        // Same proof, next payment slot: must fail, so it cannot be replayed.
        let mut replay = public;
        replay.nonce = 6;
        assert!(!Groth16::<Bn254>::verify(&vk, &replay.to_vec(), &proof).unwrap());
    }
}

