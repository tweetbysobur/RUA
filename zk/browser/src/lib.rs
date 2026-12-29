//! The prover as WebAssembly, so the dashboard can prove a payment in the
//! owner's browser. Same circuit, key and policy rules as the `zkpay` tool.
//!
//! Every call takes JSON (or the key) that the page wrote into memory from
//! `alloc`, and returns a pointer to a 4-byte little-endian length and that
//! many bytes of JSON. A failure is `{"error": "..."}`.

use ark_bn254::{Bn254, Fr};
use ark_ff::Zero;
use ark_groth16::ProvingKey;
use ark_serialize::CanonicalDeserialize;
use rand_chacha::{rand_core::SeedableRng, ChaCha20Rng};
use serde::Deserialize;
use serde_json::json;
use std::sync::OnceLock;
use stellar_strkey::Strkey;
use zkpay::{
    anyhow_like::Result, context, fr_be, fr_from_hex, g1_bytes, g2_bytes, merchant_id, network_id,
    task_hash, Policy, MAX_MERCHANTS,
};

// Randomness comes only from the seed the page passes in, so nothing here may ask for its own.
fn no_random(_: &mut [u8]) -> core::result::Result<(), getrandom::Error> {
    Err(getrandom::Error::UNSUPPORTED)
}
getrandom::register_custom_getrandom!(no_random);

static KEY: OnceLock<ProvingKey<Bn254>> = OnceLock::new();

/// Same fields as the policy file `zkpay new-policy` writes.
#[derive(Deserialize)]
struct PolicyFile {
    merchants: Vec<String>,
    per_payment_limit: String,
    budget: String,
    task: String,
    salt: String,
}

impl PolicyFile {
    fn to_policy(&self) -> Result<Policy> {
        if self.merchants.is_empty() || self.merchants.len() > MAX_MERCHANTS {
            return Err(format!("a policy needs 1 to {MAX_MERCHANTS} merchants").into());
        }
        let mut merchants = [Fr::zero(); MAX_MERCHANTS];
        for (slot, address) in merchants.iter_mut().zip(&self.merchants) {
            check_address(address)?;
            *slot = merchant_id(address);
        }
        let policy = Policy {
            merchants,
            per_payment_limit: self.per_payment_limit.parse()?,
            budget: self.budget.parse()?,
            task: task_hash(&self.task),
            salt: fr_from_hex(&self.salt)?,
        };
        if policy.per_payment_limit == 0
            || policy.budget == 0
            || policy.per_payment_limit > policy.budget
        {
            return Err(
                "limits must be above zero and the per-payment limit at most the budget".into(),
            );
        }
        Ok(policy)
    }
}

#[derive(Deserialize)]
struct Payment {
    policy: PolicyFile,
    network_passphrase: String,
    wallet: String,
    mandate: u32,
    merchant: String,
    amount: String,
    spent: String,
    nonce: String,
    /// 32 random bytes, hex.
    seed: String,
}

fn check_address(a: &str) -> Result<()> {
    match Strkey::from_string(a) {
        Ok(Strkey::PublicKeyEd25519(_)) | Ok(Strkey::Contract(_)) => Ok(()),
        _ => Err(format!("not a Stellar account or contract address: {a}").into()),
    }
}

fn check_contract(a: &str) -> Result<()> {
    match Strkey::from_string(a) {
        Ok(Strkey::Contract(_)) => Ok(()),
        _ => Err(format!("not a Stellar contract address: {a}").into()),
    }
}

fn commit(input: &[u8]) -> Result<String> {
    let policy = serde_json::from_slice::<PolicyFile>(input)?.to_policy()?;
    Ok(json!({ "commitment": hex::encode(fr_be(&policy.commitment())) }).to_string())
}

fn prove_payment(input: &[u8]) -> Result<String> {
    let p: Payment = serde_json::from_slice(input)?;
    check_address(&p.merchant)?;
    check_contract(&p.wallet)?;
    let seed: [u8; 32] = hex::decode(&p.seed)?
        .try_into()
        .map_err(|_| "the seed must be 32 bytes")?;
    let key = KEY.get().ok_or("the proving key is not loaded")?;
    let (proof, public) = zkpay::prove(
        key,
        &p.policy.to_policy()?,
        context(&network_id(&p.network_passphrase), &p.wallet, p.mandate),
        merchant_id(&p.merchant),
        p.amount.parse()?,
        p.spent.parse()?,
        p.nonce.parse()?,
        &mut ChaCha20Rng::from_seed(seed),
    )?;
    Ok(json!({
        "proof": {
            "a": hex::encode(g1_bytes(&proof.a)),
            "b": hex::encode(g2_bytes(&proof.b)),
            "c": hex::encode(g1_bytes(&proof.c)),
        },
        "commitment": hex::encode(fr_be(&public.commitment)),
        "context": hex::encode(fr_be(&public.context)),
        "merchant_id": hex::encode(fr_be(&public.merchant)),
        "amount": public.amount.to_string(),
        "spent": public.spent.to_string(),
        "nonce": public.nonce.to_string(),
    })
    .to_string())
}

fn load(input: &[u8]) -> Result<String> {
    let key = ProvingKey::<Bn254>::deserialize_compressed(input)?;
    let _ = KEY.set(key);
    Ok("{}".into())
}

fn answer(result: Result<String>) -> *const u8 {
    let text = result.unwrap_or_else(|e| json!({ "error": e.to_string() }).to_string());
    let mut bytes = (text.len() as u32).to_le_bytes().to_vec();
    bytes.extend_from_slice(text.as_bytes());
    Box::leak(bytes.into_boxed_slice()).as_ptr()
}

/// Memory for one input. The call that takes it frees it.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::leak(vec![0u8; len].into_boxed_slice()).as_mut_ptr()
}

/// # Safety
/// `input` and `len` must come from one `alloc(len)` call and be used once.
unsafe fn take(input: *mut u8, len: usize) -> Box<[u8]> {
    Box::from_raw(core::ptr::slice_from_raw_parts_mut(input, len))
}

/// # Safety
/// See `take`.
#[no_mangle]
pub unsafe extern "C" fn load_key(input: *mut u8, len: usize) -> *const u8 {
    answer(load(&take(input, len)))
}

/// # Safety
/// See `take`.
#[no_mangle]
pub unsafe extern "C" fn commitment(input: *mut u8, len: usize) -> *const u8 {
    answer(commit(&take(input, len)))
}

/// # Safety
/// See `take`.
#[no_mangle]
pub unsafe extern "C" fn prove(input: *mut u8, len: usize) -> *const u8 {
    answer(prove_payment(&take(input, len)))
}
