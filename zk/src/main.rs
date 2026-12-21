//! `zkpay`: policy files, payment proofs and the key ceremony for RUA.

use ark_bn254::{Bn254, Fr};
use ark_ff::Zero;
use ark_groth16::{ProvingKey, VerifyingKey};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use blake2::{Blake2b512, Digest};
use clap::{Parser, Subcommand};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use zkpay::{
    anyhow_like::Result,
    ceremony::{self, Contribution},
    context, fr_be, fr_from_hex, g1_bytes, g1_from_bytes, g2_bytes, g2_from_bytes, merchant_id,
    network_id, task_hash, Policy, MAX_MERCHANTS,
};

#[derive(Parser)]
#[command(
    name = "zkpay",
    about = "Private spending policies, payment proofs and key ceremony for RUA wallets"
)]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Write a new private mandate policy with a fresh random salt and print its commitment.
    NewPolicy {
        /// Approved merchant address (G... or C...). Repeat for each, up to 8.
        #[arg(long = "merchant", required = true)]
        merchants: Vec<String>,
        /// Largest single payment, in stroops (1 XLM = 10,000,000).
        #[arg(long)]
        per_payment_limit: u64,
        /// Most the mandate may spend in total, in stroops.
        #[arg(long)]
        budget: u64,
        /// Task label. Only its hash goes into the commitment.
        #[arg(long)]
        task: String,
        #[arg(long, default_value = "policy.json")]
        out: PathBuf,
    },
    /// Print the on-chain commitment of a policy file.
    Commitment {
        #[arg(long, default_value = "policy.json")]
        policy: PathBuf,
    },
    /// Print the field id the contract derives for a merchant address.
    MerchantId { address: String },
    /// Print the context the contract derives for a wallet's mandate.
    Context {
        #[arg(long)]
        network_passphrase: String,
        #[arg(long)]
        wallet: String,
        #[arg(long)]
        mandate: u32,
    },
    /// Prove one payment and print the proof and public inputs as JSON.
    Prove {
        #[arg(long, default_value = "keys/spend.pk")]
        pk: PathBuf,
        #[arg(long, default_value = "policy.json")]
        policy: PathBuf,
        #[arg(long)]
        network_passphrase: String,
        /// Wallet contract address (C...).
        #[arg(long)]
        wallet: String,
        /// Mandate id in that wallet.
        #[arg(long)]
        mandate: u32,
        #[arg(long)]
        merchant: String,
        /// Payment amount in stroops.
        #[arg(long)]
        amount: u64,
        /// What the mandate has already spent, in stroops (read it from the contract).
        #[arg(long)]
        spent: u64,
        /// The mandate's payment counter (read it from the contract).
        #[arg(long)]
        nonce: u64,
    },
    /// Key ceremony: build, contribute to and check the circuit keys.
    #[command(subcommand)]
    Ceremony(CeremonyCmd),
}

#[derive(Subcommand)]
enum CeremonyCmd {
    /// Start phase 2 from a Powers of Tau file. The result is not usable until
    /// someone contributes.
    Init {
        #[arg(long)]
        ptau: PathBuf,
        /// Expected BLAKE2b-512 of the ptau file, from its publisher.
        #[arg(long)]
        ptau_blake2b: String,
        #[arg(long, default_value = "keys")]
        keys: PathBuf,
    },
    /// Add your own randomness to the keys. Your secret is used once and dropped.
    Contribute {
        /// Name or handle to record with the contribution.
        #[arg(long)]
        name: String,
        #[arg(long, default_value = "keys")]
        keys: PathBuf,
    },
    /// Re-derive the keys from the Powers of Tau and check every contribution.
    Verify {
        #[arg(long)]
        ptau: PathBuf,
        #[arg(long, default_value = "keys")]
        keys: PathBuf,
    },
}

/// Private policy file. Keep it off chain and out of version control.
#[derive(Serialize, Deserialize)]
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

/// Contract address (C...) with a valid checksum.
fn check_contract(a: &str) -> Result<()> {
    match stellar_strkey::Strkey::from_string(a) {
        Ok(stellar_strkey::Strkey::Contract(_)) => Ok(()),
        _ => Err(format!("not a Stellar contract address: {a}").into()),
    }
}

/// Write a file only its owner can read.
fn write_private(path: &Path, text: &str) -> Result<()> {
    use std::io::Write;
    #[cfg(unix)]
    use std::os::unix::fs::OpenOptionsExt;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    opts.mode(0o600);
    opts.open(path)?.write_all(text.as_bytes())?;
    Ok(())
}

/// Account (G...) or contract (C...) address with a valid checksum.
fn check_address(a: &str) -> Result<()> {
    match stellar_strkey::Strkey::from_string(a) {
        Ok(stellar_strkey::Strkey::PublicKeyEd25519(_))
        | Ok(stellar_strkey::Strkey::Contract(_)) => Ok(()),
        _ => Err(format!("not a Stellar account or contract address: {a}").into()),
    }
}

#[derive(Serialize)]
struct VkJson {
    alpha: String,
    beta: String,
    gamma: String,
    delta: String,
    ic: Vec<String>,
}

#[derive(Serialize)]
struct ProofJson {
    a: String,
    b: String,
    c: String,
}

#[derive(Serialize)]
struct ProveOutput {
    proof: ProofJson,
    commitment: String,
    context: String,
    merchant_id: String,
    amount: String,
    spent: String,
    nonce: String,
}

/// Public ceremony record, kept next to the keys.
#[derive(Serialize, Deserialize)]
struct Transcript {
    phase1: Phase1,
    contributions: Vec<ContributionJson>,
}

#[derive(Serialize, Deserialize)]
struct Phase1 {
    file: String,
    blake2b: String,
}

#[derive(Serialize, Deserialize)]
struct ContributionJson {
    name: String,
    delta_g1: String,
    delta_g2: String,
    d_g2: String,
}

impl ContributionJson {
    fn from(c: &Contribution) -> Self {
        Self {
            name: c.name.clone(),
            delta_g1: hex::encode(g1_bytes(&c.delta_g1)),
            delta_g2: hex::encode(g2_bytes(&c.delta_g2)),
            d_g2: hex::encode(g2_bytes(&c.d_g2)),
        }
    }
    fn parse(&self) -> Result<Contribution> {
        Ok(Contribution {
            name: self.name.clone(),
            delta_g1: g1_from_bytes(&hex::decode(&self.delta_g1)?)?,
            delta_g2: g2_from_bytes(&hex::decode(&self.delta_g2)?)?,
            d_g2: g2_from_bytes(&hex::decode(&self.d_g2)?)?,
        })
    }
}

fn main() {
    if let Err(e) = run(Cli::parse()) {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn run(cli: Cli) -> Result<()> {
    match cli.cmd {
        Cmd::NewPolicy {
            merchants,
            per_payment_limit,
            budget,
            task,
            out,
        } => {
            let mut salt = [0u8; 32];
            OsRng.fill_bytes(&mut salt[1..]); // 248 random bits, always a valid field element
            let file = PolicyFile {
                merchants,
                per_payment_limit: per_payment_limit.to_string(),
                budget: budget.to_string(),
                task,
                salt: hex::encode(salt),
            };
            let policy = file.to_policy()?;
            write_private(&out, &serde_json::to_string_pretty(&file)?)?;
            println!("{}", hex::encode(fr_be(&policy.commitment())));
        }
        Cmd::Commitment { policy } => {
            let p = load_policy(&policy)?;
            println!("{}", hex::encode(fr_be(&p.commitment())));
        }
        Cmd::MerchantId { address } => {
            check_address(&address)?;
            println!("{}", hex::encode(fr_be(&merchant_id(&address))));
        }
        Cmd::Context {
            network_passphrase,
            wallet,
            mandate,
        } => {
            check_contract(&wallet)?;
            println!(
                "{}",
                hex::encode(fr_be(&context(
                    &network_id(&network_passphrase),
                    &wallet,
                    mandate
                )))
            );
        }
        Cmd::Prove {
            pk,
            policy,
            network_passphrase,
            wallet,
            mandate,
            merchant,
            amount,
            spent,
            nonce,
        } => {
            check_address(&merchant)?;
            check_contract(&wallet)?;
            let pk = load_pk(&pk)?;
            let p = load_policy(&policy)?;
            let ctx = context(&network_id(&network_passphrase), &wallet, mandate);
            let (proof, public) = zkpay::prove(
                &pk,
                &p,
                ctx,
                merchant_id(&merchant),
                amount,
                spent,
                nonce,
                &mut OsRng,
            )?;
            let out = ProveOutput {
                proof: ProofJson {
                    a: hex::encode(g1_bytes(&proof.a)),
                    b: hex::encode(g2_bytes(&proof.b)),
                    c: hex::encode(g1_bytes(&proof.c)),
                },
                commitment: hex::encode(fr_be(&public.commitment)),
                context: hex::encode(fr_be(&public.context)),
                merchant_id: hex::encode(fr_be(&public.merchant)),
                amount: public.amount.to_string(),
                spent: public.spent.to_string(),
                nonce: public.nonce.to_string(),
            };
            println!("{}", serde_json::to_string(&out)?);
        }
        Cmd::Ceremony(cmd) => ceremony_cmd(cmd)?,
    }
    Ok(())
}

fn ceremony_cmd(cmd: CeremonyCmd) -> Result<()> {
    match cmd {
        CeremonyCmd::Init {
            ptau,
            ptau_blake2b,
            keys,
        } => {
            let (initial, file) = initial_from_ptau(&ptau, Some(&ptau_blake2b))?;
            fs::create_dir_all(&keys)?;
            let name = ptau
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            save_keys(
                &keys,
                &initial,
                &Transcript {
                    phase1: Phase1 {
                        file: name,
                        blake2b: file,
                    },
                    contributions: vec![],
                },
            )?;
            println!(
                "phase 2 started in {}. Add at least one contribution before using these keys.",
                keys.display()
            );
        }
        CeremonyCmd::Contribute { name, keys } => {
            let mut pk = load_pk(&keys.join("spend.pk"))?;
            let mut transcript = load_transcript(&keys)?;
            let c = ceremony::contribute(&mut pk, &name, &mut OsRng);
            transcript.contributions.push(ContributionJson::from(&c));
            save_keys(&keys, &pk, &transcript)?;
            println!(
                "contribution {} by {name} added",
                transcript.contributions.len()
            );
        }
        CeremonyCmd::Verify { ptau, keys } => {
            let transcript = load_transcript(&keys)?;
            let (initial, _) = initial_from_ptau(&ptau, Some(&transcript.phase1.blake2b))?;
            let pk = load_pk(&keys.join("spend.pk"))?;
            let contributions = transcript
                .contributions
                .iter()
                .map(ContributionJson::parse)
                .collect::<Result<Vec<_>>>()?;
            ceremony::verify(&initial, &pk, &contributions, &mut OsRng)?;
            let vk_file = fs::read_to_string(keys.join("vk.json"))?;
            if vk_file != serde_json::to_string_pretty(&vk_json(&pk.vk))? {
                return Err("vk.json does not match spend.pk".into());
            }
            println!(
                "keys check out: phase 1 {} ({}), phase 2 contributions:",
                transcript.phase1.file,
                &transcript.phase1.blake2b[..16]
            );
            for (i, c) in contributions.iter().enumerate() {
                println!("  {}. {}", i + 1, c.name);
            }
        }
    }
    Ok(())
}

fn initial_from_ptau(
    path: &Path,
    expected_blake2b: Option<&str>,
) -> Result<(ProvingKey<Bn254>, String)> {
    let file = fs::read(path)?;
    let hash = hex::encode(Blake2b512::digest(&file));
    if let Some(expected) = expected_blake2b {
        if !hash.eq_ignore_ascii_case(expected.trim()) {
            return Err(format!("ptau file hash {hash} does not match the published one").into());
        }
    }
    let n = ceremony::domain_size()?;
    let powers = ceremony::read_ptau(&file, n)?;
    Ok((ceremony::initial_keys(&powers)?, hash))
}

fn save_keys(dir: &Path, pk: &ProvingKey<Bn254>, transcript: &Transcript) -> Result<()> {
    let mut buf = Vec::new();
    pk.serialize_compressed(&mut buf)?;
    fs::write(dir.join("spend.pk"), buf)?;
    fs::write(
        dir.join("vk.json"),
        serde_json::to_string_pretty(&vk_json(&pk.vk))?,
    )?;
    fs::write(
        dir.join("ceremony.json"),
        serde_json::to_string_pretty(transcript)? + "\n",
    )?;
    Ok(())
}

fn load_transcript(dir: &Path) -> Result<Transcript> {
    Ok(serde_json::from_slice(&fs::read(
        dir.join("ceremony.json"),
    )?)?)
}

fn load_pk(path: &Path) -> Result<ProvingKey<Bn254>> {
    Ok(ProvingKey::<Bn254>::deserialize_compressed(
        &fs::read(path)?[..],
    )?)
}

fn load_policy(path: &PathBuf) -> Result<Policy> {
    let file: PolicyFile = serde_json::from_slice(&fs::read(path)?)?;
    file.to_policy()
}

fn vk_json(vk: &VerifyingKey<Bn254>) -> VkJson {
    VkJson {
        alpha: hex::encode(g1_bytes(&vk.alpha_g1)),
        beta: hex::encode(g2_bytes(&vk.beta_g2)),
        gamma: hex::encode(g2_bytes(&vk.gamma_g2)),
        delta: hex::encode(g2_bytes(&vk.delta_g2)),
        ic: vk
            .gamma_abc_g1
            .iter()
            .map(|p| hex::encode(g1_bytes(p)))
            .collect(),
    }
}
