#![no_std]
//! Groth16 verifier over BN254 for the RUA spend circuit.
//!
//! The verification key is fixed at deploy time and cannot be changed, so a
//! wallet that points at this contract always checks proofs against the same
//! circuit. Uses the BN254 host functions added in Protocol 25.

use soroban_sdk::{
    contract, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, BytesN, Env, Vec, U256,
};

/// Groth16 verification key, encoded for the Soroban BN254 host functions.
#[contracttype]
#[derive(Clone)]
pub struct VerificationKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    /// One point per public input, plus one.
    pub ic: Vec<BytesN<64>>,
}

/// Groth16 proof: A and C in G1, B in G2.
#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[contracttype]
enum DataKey {
    Vk,
}

/// BN254 scalar field modulus r, big endian.
const FR_MODULUS: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

#[contract]
pub struct Verifier;

#[contractimpl]
impl Verifier {
    pub fn __constructor(env: Env, vk: VerificationKey) {
        if vk.ic.is_empty() {
            panic!("verification key has no input points");
        }
        env.storage().instance().set(&DataKey::Vk, &vk);
    }

    /// Number of public inputs this verifier expects.
    pub fn input_count(env: Env) -> u32 {
        Self::vk(&env).ic.len() - 1
    }

    /// Returns true only for a valid proof of the given public inputs.
    /// Wrong input count or an input outside the scalar field returns false.
    /// It never extends storage lifetimes, so the agent paying for a proof
    /// check never pays storage rent. The owner keeps the verifier live with
    /// scripts/extend-ttl.sh.
    pub fn verify(env: Env, proof: Proof, public: Vec<U256>) -> bool {
        let vk = Self::vk(&env);
        if public.len() + 1 != vk.ic.len() {
            return false;
        }
        let modulus = U256::from_be_bytes(&env, &BytesN::from_array(&env, &FR_MODULUS).into());
        let bn = env.crypto().bn254();

        // vk_x = IC[0] + sum(public[i] * IC[i + 1])
        let mut vk_x = Bn254G1Affine::from_bytes(vk.ic.get_unchecked(0));
        for (i, input) in public.iter().enumerate() {
            if input >= modulus {
                return false;
            }
            let point = Bn254G1Affine::from_bytes(vk.ic.get_unchecked(i as u32 + 1));
            let term = bn.g1_mul(&point, &Bn254Fr::from_u256(input));
            vk_x = bn.g1_add(&vk_x, &term);
        }

        // e(-A, B) * e(alpha, beta) * e(vk_x, gamma) * e(C, delta) == 1
        let neg_a = -Bn254G1Affine::from_bytes(proof.a);
        bn.pairing_check(
            vec![
                &env,
                neg_a,
                Bn254G1Affine::from_bytes(vk.alpha),
                vk_x,
                Bn254G1Affine::from_bytes(proof.c),
            ],
            vec![
                &env,
                Bn254G2Affine::from_bytes(proof.b),
                Bn254G2Affine::from_bytes(vk.beta),
                Bn254G2Affine::from_bytes(vk.gamma),
                Bn254G2Affine::from_bytes(vk.delta),
            ],
        )
    }

    fn vk(env: &Env) -> VerificationKey {
        env.storage()
            .instance()
            .get(&DataKey::Vk)
            .expect("verifier is not set up")
    }
}
