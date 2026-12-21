//! Groth16 keys from a public Powers of Tau ceremony plus a multi-party
//! phase 2, so no single person ever knows the setup secrets.
//!
//! Phase 1 comes from a `.ptau` file of the Hermez/Polygon Powers of Tau
//! (snarkjs format). It holds [tau^i], [alpha tau^i], [beta tau^i] made by
//! many independent contributors; forging proofs needs all of them to have
//! colluded. From it we build the circuit's keys with gamma = delta = 1,
//! mirroring arkworks' Groth16 generator (libsnark QAP reduction) exactly,
//! only with the secrets replaced by their published group elements.
//!
//! Phase 2 is circuit specific. Each contributor multiplies delta by a fresh
//! random d and divides the L and H queries by it, then forgets d. One honest
//! contributor is enough. Every step is publicly checkable with pairings.

use crate::{Fr, SpendCircuit};
use ark_bn254::{Bn254, Fq, Fq2, G1Affine, G1Projective, G2Affine, G2Projective};
use ark_ec::{pairing::Pairing, AffineRepr, CurveGroup, VariableBaseMSM};
use ark_ff::{BigInteger, Field, PrimeField, UniformRand, Zero};
use ark_groth16::{ProvingKey, VerifyingKey};
use ark_poly::{EvaluationDomain, GeneralEvaluationDomain};
use ark_relations::gr1cs::{
    ConstraintSynthesizer, ConstraintSystem, OptimizationGoal, SynthesisMode,
};
use ark_std::rand::{CryptoRng, RngCore};
use std::collections::HashMap;

pub type Error = crate::anyhow_like::Error;
pub type Result<T> = crate::anyhow_like::Result<T>;

/// The phase 1 elements one circuit needs, in affine form.
pub struct PowersOfTau {
    /// [tau^i]_1 for i < 2n - 1
    pub tau_g1: Vec<G1Affine>,
    /// [tau^i]_2 for i < n
    pub tau_g2: Vec<G2Affine>,
    /// [alpha tau^i]_1 for i < n
    pub alpha_tau_g1: Vec<G1Affine>,
    /// [beta tau^i]_1 for i < n
    pub beta_tau_g1: Vec<G1Affine>,
    pub beta_g2: G2Affine,
}

// ---------------------------------------------------------------------------
// snarkjs .ptau reader. Layout: "ptau", u32 version, u32 section count, then
// sections of (u32 id, u64 size, data). Field elements are 32-byte little
// endian in Montgomery form; Fq2 is c0 then c1; points are x then y.
// ---------------------------------------------------------------------------

const SECTION_HEADER: u32 = 1;
const SECTION_TAU_G1: u32 = 2;
const SECTION_TAU_G2: u32 = 3;
const SECTION_ALPHA_TAU_G1: u32 = 4;
const SECTION_BETA_TAU_G1: u32 = 5;
const SECTION_BETA_G2: u32 = 6;

fn r_inverse() -> Fq {
    Fq::from(2u64)
        .pow([256u64])
        .inverse()
        .expect("2^256 is invertible mod q")
}

fn read_fq(bytes: &[u8], r_inv: &Fq) -> Result<Fq> {
    let raw = Fq::from_le_bytes_mod_order(bytes);
    let mut le = raw.into_bigint().to_bytes_le();
    le.resize(32, 0);
    if le != bytes {
        return Err("ptau field element is not reduced".into());
    }
    Ok(raw * r_inv)
}

fn read_g1(bytes: &[u8], r_inv: &Fq) -> Result<G1Affine> {
    if bytes.iter().all(|b| *b == 0) {
        return Ok(G1Affine::zero());
    }
    let p = G1Affine::new_unchecked(
        read_fq(&bytes[..32], r_inv)?,
        read_fq(&bytes[32..64], r_inv)?,
    );
    if !p.is_on_curve() || !p.is_in_correct_subgroup_assuming_on_curve() {
        return Err("ptau G1 point is not on the curve".into());
    }
    Ok(p)
}

fn read_g2(bytes: &[u8], r_inv: &Fq) -> Result<G2Affine> {
    if bytes.iter().all(|b| *b == 0) {
        return Ok(G2Affine::zero());
    }
    let x = Fq2::new(
        read_fq(&bytes[..32], r_inv)?,
        read_fq(&bytes[32..64], r_inv)?,
    );
    let y = Fq2::new(
        read_fq(&bytes[64..96], r_inv)?,
        read_fq(&bytes[96..128], r_inv)?,
    );
    let p = G2Affine::new_unchecked(x, y);
    if !p.is_on_curve() || !p.is_in_correct_subgroup_assuming_on_curve() {
        return Err("ptau G2 point is not on the curve or not in the subgroup".into());
    }
    Ok(p)
}

/// Read the first `n` powers (and 2n - 1 G1 powers) from a snarkjs ptau file.
pub fn read_ptau(file: &[u8], n: usize) -> Result<PowersOfTau> {
    if file.len() < 12 || &file[..4] != b"ptau" {
        return Err("not a ptau file".into());
    }
    let u32_at = |o: usize| u32::from_le_bytes(file[o..o + 4].try_into().unwrap());
    let u64_at = |o: usize| u64::from_le_bytes(file[o..o + 8].try_into().unwrap());
    let sections_count = u32_at(8) as usize;
    let mut sections: HashMap<u32, &[u8]> = HashMap::new();
    let mut offset = 12;
    for _ in 0..sections_count {
        if offset + 12 > file.len() {
            return Err("ptau file is truncated".into());
        }
        let id = u32_at(offset);
        let size = u64_at(offset + 4) as usize;
        let start = offset + 12;
        let end = start
            .checked_add(size)
            .filter(|e| *e <= file.len())
            .ok_or("ptau section runs past the end")?;
        sections.insert(id, &file[start..end]);
        offset = end;
    }
    let section = |id: u32| {
        sections
            .get(&id)
            .copied()
            .ok_or_else(|| Error::from(format!("ptau file has no section {id}")))
    };

    let header = section(SECTION_HEADER)?;
    let n8 = u32::from_le_bytes(header[..4].try_into().unwrap()) as usize;
    if n8 != 32 {
        return Err("ptau file is not for BN254".into());
    }
    let q = &header[4..36];
    let mut expected_q = Fq::MODULUS.to_bytes_le();
    expected_q.resize(32, 0);
    if q != expected_q.as_slice() {
        return Err("ptau file is not for BN254".into());
    }
    let power = u32::from_le_bytes(header[36..40].try_into().unwrap());
    if (1usize << power) < n {
        return Err(format!("ptau file has 2^{power} powers, the circuit needs {n}").into());
    }

    let r_inv = r_inverse();
    let g1s = |data: &[u8], count: usize| -> Result<Vec<G1Affine>> {
        if data.len() < count * 64 {
            return Err("ptau section is too short".into());
        }
        (0..count)
            .map(|i| read_g1(&data[i * 64..(i + 1) * 64], &r_inv))
            .collect()
    };
    let g2s = |data: &[u8], count: usize| -> Result<Vec<G2Affine>> {
        if data.len() < count * 128 {
            return Err("ptau section is too short".into());
        }
        (0..count)
            .map(|i| read_g2(&data[i * 128..(i + 1) * 128], &r_inv))
            .collect()
    };

    Ok(PowersOfTau {
        tau_g1: g1s(section(SECTION_TAU_G1)?, 2 * n - 1)?,
        tau_g2: g2s(section(SECTION_TAU_G2)?, n)?,
        alpha_tau_g1: g1s(section(SECTION_ALPHA_TAU_G1)?, n)?,
        beta_tau_g1: g1s(section(SECTION_BETA_TAU_G1)?, n)?,
        beta_g2: g2s(section(SECTION_BETA_G2)?, 1)?[0],
    })
}

/// Write a ptau file from known secrets. Only for tests: whoever knows these
/// secrets can forge proofs.
pub fn write_test_ptau(power: u32, tau: Fr, alpha: Fr, beta: Fr) -> Vec<u8> {
    let n = 1usize << power;
    let r = Fq::from(2u64).pow([256u64]);
    let fq = |x: Fq| {
        let mut b = (x * r).into_bigint().to_bytes_le();
        b.resize(32, 0);
        b
    };
    let g1 = |p: G1Affine| {
        let (x, y) = p.xy().unwrap();
        [fq(x), fq(y)].concat()
    };
    let g2 = |p: G2Affine| {
        let (x, y) = p.xy().unwrap();
        [fq(x.c0), fq(x.c1), fq(y.c0), fq(y.c1)].concat()
    };
    let powers: Vec<Fr> = (0..2 * n)
        .scan(Fr::from(1u64), |acc, _| {
            let v = *acc;
            *acc *= tau;
            Some(v)
        })
        .collect();
    let gen1 = G1Affine::generator();
    let gen2 = G2Affine::generator();
    let mut sections: Vec<(u32, Vec<u8>)> = Vec::new();
    let mut header = 32u32.to_le_bytes().to_vec();
    let mut q = Fq::MODULUS.to_bytes_le();
    q.resize(32, 0);
    header.extend(q);
    header.extend(power.to_le_bytes());
    header.extend(power.to_le_bytes());
    sections.push((SECTION_HEADER, header));
    sections.push((
        SECTION_TAU_G1,
        powers[..2 * n - 1]
            .iter()
            .flat_map(|t| g1((gen1 * t).into_affine()))
            .collect(),
    ));
    sections.push((
        SECTION_TAU_G2,
        powers[..n]
            .iter()
            .flat_map(|t| g2((gen2 * t).into_affine()))
            .collect(),
    ));
    sections.push((
        SECTION_ALPHA_TAU_G1,
        powers[..n]
            .iter()
            .flat_map(|t| g1((gen1 * (alpha * t)).into_affine()))
            .collect(),
    ));
    sections.push((
        SECTION_BETA_TAU_G1,
        powers[..n]
            .iter()
            .flat_map(|t| g1((gen1 * (beta * t)).into_affine()))
            .collect(),
    ));
    sections.push((SECTION_BETA_G2, g2((gen2 * beta).into_affine())));
    let mut out = b"ptau".to_vec();
    out.extend(1u32.to_le_bytes());
    out.extend((sections.len() as u32).to_le_bytes());
    for (id, data) in sections {
        out.extend(id.to_le_bytes());
        out.extend((data.len() as u64).to_le_bytes());
        out.extend(data);
    }
    out
}

// ---------------------------------------------------------------------------
// Phase 2 start: keys for the spend circuit with gamma = delta = 1.
// ---------------------------------------------------------------------------

struct Shape {
    matrices: [Vec<Vec<(Fr, usize)>>; 3],
    num_constraints: usize,
    num_instance: usize,
    num_variables: usize,
    domain: GeneralEvaluationDomain<Fr>,
}

/// The spend circuit's R1CS, built the same way arkworks' generator does.
fn circuit_shape() -> Result<Shape> {
    let cs = ConstraintSystem::<Fr>::new_ref();
    cs.set_optimization_goal(OptimizationGoal::Constraints);
    cs.set_mode(SynthesisMode::Setup);
    SpendCircuit::sample().generate_constraints(cs.clone())?;
    cs.finalize();
    let all = cs.to_matrices()?;
    let m = all
        .get(ark_relations::gr1cs::R1CS_PREDICATE_LABEL)
        .ok_or("circuit has no R1CS predicate")?;
    let num_constraints = cs.num_constraints();
    let num_instance = cs.num_instance_variables();
    let domain = GeneralEvaluationDomain::<Fr>::new(num_constraints + num_instance)
        .ok_or("circuit is too large")?;
    Ok(Shape {
        matrices: [m[0].clone(), m[1].clone(), m[2].clone()],
        num_constraints,
        num_instance,
        num_variables: num_instance + cs.num_witness_variables(),
        domain,
    })
}

/// Size of the evaluation domain the circuit needs, a power of two.
pub fn domain_size() -> Result<usize> {
    Ok(circuit_shape()?.domain.size())
}

fn lagrange<G: ark_poly::domain::DomainCoeff<Fr>>(
    domain: &GeneralEvaluationDomain<Fr>,
    powers: Vec<G>,
) -> Vec<G> {
    // [L_k(tau)] = (1/n) sum_i w^{-ik} [tau^i], an inverse FFT over the group.
    let mut v = powers;
    domain.ifft_in_place(&mut v);
    v
}

/// For each variable, sum over constraints of coefficient times basis point,
/// plus the libsnark input-consistency rows for instance variables.
fn evaluate<G: CurveGroup<ScalarField = Fr>>(
    shape: &Shape,
    which: usize,
    basis: &[G],
    with_inputs: bool,
) -> Vec<G> {
    let mut out = vec![G::zero(); shape.num_variables];
    for (row, terms) in shape.matrices[which].iter().enumerate() {
        for (coeff, var) in terms {
            out[*var] += basis[row] * coeff;
        }
    }
    if with_inputs {
        for (var, slot) in out.iter_mut().enumerate().take(shape.num_instance) {
            *slot += basis[shape.num_constraints + var];
        }
    }
    out
}

/// Build the circuit keys from phase 1 with gamma = delta = 1. Not safe to
/// use until at least one phase 2 contribution has been applied.
pub fn initial_keys(ptau: &PowersOfTau) -> Result<ProvingKey<Bn254>> {
    let shape = circuit_shape()?;
    let n = shape.domain.size();
    if ptau.tau_g2.len() < n || ptau.tau_g1.len() < 2 * n - 1 {
        return Err("not enough powers of tau for this circuit".into());
    }
    let proj1 = |v: &[G1Affine]| {
        v.iter()
            .map(|p| p.into_group())
            .collect::<Vec<G1Projective>>()
    };
    let proj2 = |v: &[G2Affine]| {
        v.iter()
            .map(|p| p.into_group())
            .collect::<Vec<G2Projective>>()
    };

    let l_tau = lagrange(&shape.domain, proj1(&ptau.tau_g1[..n]));
    let l_tau_g2 = lagrange(&shape.domain, proj2(&ptau.tau_g2[..n]));
    let l_alpha = lagrange(&shape.domain, proj1(&ptau.alpha_tau_g1[..n]));
    let l_beta = lagrange(&shape.domain, proj1(&ptau.beta_tau_g1[..n]));

    let a_tau = evaluate(&shape, 0, &l_tau, true);
    let b_tau = evaluate(&shape, 1, &l_tau, false);
    let b_tau_g2 = evaluate(&shape, 1, &l_tau_g2, false);
    let a_beta = evaluate(&shape, 0, &l_beta, true);
    let b_alpha = evaluate(&shape, 1, &l_alpha, false);
    let c_tau = evaluate(&shape, 2, &l_tau, false);

    // beta a_i + alpha b_i + c_i, divided by gamma (instance) or delta (witness), both 1 here.
    let abc: Vec<G1Projective> = (0..shape.num_variables)
        .map(|i| a_beta[i] + b_alpha[i] + c_tau[i])
        .collect();
    // h_i = tau^i Z(tau) / delta = [tau^(i+n)] - [tau^i], for i < n - 1.
    let h: Vec<G1Projective> = (0..n - 1)
        .map(|i| ptau.tau_g1[i + n].into_group() - ptau.tau_g1[i])
        .collect();

    let to_affine1 = |v: Vec<G1Projective>| G1Projective::normalize_batch(&v);
    let vk = VerifyingKey::<Bn254> {
        alpha_g1: ptau.alpha_tau_g1[0],
        beta_g2: ptau.beta_g2,
        gamma_g2: G2Affine::generator(),
        delta_g2: G2Affine::generator(),
        gamma_abc_g1: to_affine1(abc[..shape.num_instance].to_vec()),
    };
    Ok(ProvingKey {
        vk,
        beta_g1: ptau.beta_tau_g1[0],
        delta_g1: G1Affine::generator(),
        a_query: to_affine1(a_tau),
        b_g1_query: to_affine1(b_tau),
        b_g2_query: G2Projective::normalize_batch(&b_tau_g2),
        h_query: to_affine1(h),
        l_query: to_affine1(abc[shape.num_instance..].to_vec()),
    })
}

// ---------------------------------------------------------------------------
// Phase 2 contributions.
// ---------------------------------------------------------------------------

/// Public record of one contribution: the new delta and [d]_2, where d is the
/// contributor's secret factor (delta_new = delta_old * d).
#[derive(Clone, Debug)]
pub struct Contribution {
    pub name: String,
    pub delta_g1: G1Affine,
    pub delta_g2: G2Affine,
    pub d_g2: G2Affine,
}

/// Apply one contribution. The secret factor lives only inside this call.
pub fn contribute<R: RngCore + CryptoRng>(
    pk: &mut ProvingKey<Bn254>,
    name: &str,
    rng: &mut R,
) -> Contribution {
    let mut d = Fr::rand(rng);
    while d.is_zero() {
        d = Fr::rand(rng);
    }
    let d_inv = d.inverse().unwrap();
    pk.delta_g1 = (pk.delta_g1 * d).into_affine();
    pk.vk.delta_g2 = (pk.vk.delta_g2 * d).into_affine();
    let scale = |v: &[G1Affine]| {
        G1Projective::normalize_batch(&v.iter().map(|p| *p * d_inv).collect::<Vec<_>>())
    };
    pk.l_query = scale(&pk.l_query);
    pk.h_query = scale(&pk.h_query);
    let d_g2 = (G2Affine::generator() * d).into_affine();
    d = Fr::zero(); // drop the secret
    let _ = d;
    Contribution {
        name: name.to_string(),
        delta_g1: pk.delta_g1,
        delta_g2: pk.vk.delta_g2,
        d_g2,
    }
}

fn random_combination<R: RngCore>(points: &[G1Affine], rng: &mut R) -> (G1Projective, Vec<Fr>) {
    let r: Vec<Fr> = (0..points.len()).map(|_| Fr::rand(rng)).collect();
    (G1Projective::msm(points, &r).expect("lengths match"), r)
}

/// Check that `current` is `initial` with only delta changed, through the
/// listed contributions, each a valid step on the one before.
pub fn verify<R: RngCore>(
    initial: &ProvingKey<Bn254>,
    current: &ProvingKey<Bn254>,
    contributions: &[Contribution],
    rng: &mut R,
) -> Result<()> {
    let g1 = G1Affine::generator();
    let g2 = G2Affine::generator();
    if contributions.is_empty() {
        return Err(
            "no phase 2 contributions: delta is still 1, so anyone could forge proofs".into(),
        );
    }

    // 1. Everything except delta, L and H is unchanged from phase 1.
    let same = initial.vk.alpha_g1 == current.vk.alpha_g1
        && initial.vk.beta_g2 == current.vk.beta_g2
        && initial.vk.gamma_g2 == current.vk.gamma_g2
        && initial.vk.gamma_abc_g1 == current.vk.gamma_abc_g1
        && initial.beta_g1 == current.beta_g1
        && initial.a_query == current.a_query
        && initial.b_g1_query == current.b_g1_query
        && initial.b_g2_query == current.b_g2_query
        && initial.l_query.len() == current.l_query.len()
        && initial.h_query.len() == current.h_query.len();
    if !same {
        return Err(
            "keys differ from the ones derived from the Powers of Tau and the circuit".into(),
        );
    }

    // 2. Each contribution multiplies the previous delta by its d.
    let (mut prev_g1, mut prev_g2) = (g1, g2);
    for (i, c) in contributions.iter().enumerate() {
        let step = Bn254::pairing(c.delta_g1, g2) == Bn254::pairing(prev_g1, c.d_g2);
        let pair = Bn254::pairing(c.delta_g1, g2) == Bn254::pairing(g1, c.delta_g2);
        let not_trivial = !c.d_g2.is_zero() && c.d_g2 != g2;
        if !(step && pair && not_trivial) {
            return Err(format!("contribution {} ({}) is not a valid step", i + 1, c.name).into());
        }
        let _ = prev_g2;
        prev_g1 = c.delta_g1;
        prev_g2 = c.delta_g2;
    }
    if current.delta_g1 != prev_g1 || current.vk.delta_g2 != prev_g2 {
        return Err("key delta does not match the last contribution".into());
    }

    // 3. L and H were divided by the final delta: e(sum r_i X_i, delta) == e(sum r_i X0_i, 1).
    for (name, old, new) in [
        ("L", &initial.l_query, &current.l_query),
        ("H", &initial.h_query, &current.h_query),
    ] {
        let (new_sum, r) = random_combination(new, rng);
        let old_sum = G1Projective::msm(old, &r).expect("lengths match");
        if Bn254::pairing(new_sum, current.vk.delta_g2) != Bn254::pairing(old_sum, g2) {
            return Err(format!("{name} query was not scaled by the final delta").into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{merchant_id, Policy, MAX_MERCHANTS};
    use ark_groth16::Groth16;
    use ark_snark::SNARK;
    use rand_chacha::{rand_core::SeedableRng, ChaCha20Rng};

    fn test_ptau() -> PowersOfTau {
        let n = domain_size().unwrap();
        let power = n.trailing_zeros();
        let file = write_test_ptau(
            power,
            Fr::from(987654321u64),
            Fr::from(1111u64),
            Fr::from(2222u64),
        );
        read_ptau(&file, n).unwrap()
    }

    fn policy() -> Policy {
        let mut merchants = [Fr::zero(); MAX_MERCHANTS];
        merchants[0] = merchant_id("GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7");
        Policy {
            merchants,
            per_payment_limit: 10,
            budget: 100,
            task: Fr::from(1u64),
            salt: Fr::from(5u64),
        }
    }

    #[test]
    fn keys_from_ptau_prove_and_verify_after_two_contributions() {
        let mut rng = ChaCha20Rng::seed_from_u64(11);
        let initial = initial_keys(&test_ptau()).unwrap();
        let mut pk = initial.clone();
        let c1 = contribute(&mut pk, "first", &mut rng);
        let c2 = contribute(&mut pk, "second", &mut rng);
        verify(&initial, &pk, &[c1.clone(), c2.clone()], &mut rng).unwrap();

        let p = policy();
        let (proof, public) =
            crate::prove(&pk, &p, Fr::from(77u64), p.merchants[0], 3, 0, 0, &mut rng).unwrap();
        assert!(Groth16::<Bn254>::verify(&pk.vk, &public.to_vec(), &proof).unwrap());
        let mut wrong = public;
        wrong.amount = 4;
        assert!(!Groth16::<Bn254>::verify(&pk.vk, &wrong.to_vec(), &proof).unwrap());

        // Dropping or reordering contributions fails.
        assert!(verify(&initial, &pk, std::slice::from_ref(&c2), &mut rng).is_err());
        assert!(verify(&initial, &pk, &[c2, c1], &mut rng).is_err());
    }

    #[test]
    fn uncontributed_keys_are_refused() {
        let mut rng = ChaCha20Rng::seed_from_u64(12);
        let initial = initial_keys(&test_ptau()).unwrap();
        assert!(verify(&initial, &initial, &[], &mut rng).is_err());
    }

    #[test]
    fn tampered_l_query_is_caught() {
        let mut rng = ChaCha20Rng::seed_from_u64(13);
        let initial = initial_keys(&test_ptau()).unwrap();
        let mut pk = initial.clone();
        let c = contribute(&mut pk, "only", &mut rng);
        pk.l_query[3] = (pk.l_query[3] + G1Affine::generator()).into_affine();
        assert!(verify(&initial, &pk, &[c], &mut rng).is_err());
    }

    #[test]
    fn rejects_files_that_are_not_ptau() {
        assert!(read_ptau(b"not a ptau file", 8).is_err());
    }
}
