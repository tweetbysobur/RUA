//! `zkpay`: key generation, policy files and payment proofs for RUA.

use ark_bn254::{Bn254, Fr};
use ark_ff::Zero;
use ark_groth16::{ProvingKey, VerifyingKey};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use clap::{Parser, Subcommand};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};
use zkpay::{anyhow_like::Result, fr_be, fr_from_hex, g1_bytes, g2_bytes, merchant_id, Policy, MAX_MERCHANTS};

#[derive(Parser)]
#[command(name = "zkpay", about = "Private spending policies and payment proofs for RUA wallets")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Generate Groth16 keys for the spend circuit (single-party setup).
    Setup {
        #[arg(long, default_value = "keys")]
        out: PathBuf,
    },
    /// Write a new private policy file with a fresh random salt.
    NewPolicy {
        /// Approved merchant address (G... or C...). Repeat for each, up to 8.
        #[arg(long = "merchant", required = true)]
        merchants: Vec<String>,
        /// Largest single payment, in stroops (1 XLM = 10,000,000).
        #[arg(long)]
        per_payment_cap: u64,
        /// Most the agent may spend per UTC day, in stroops.
        #[arg(long)]
        daily_cap: u64,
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
    /// Prove one payment and print the proof and public inputs as JSON.
    Prove {
        #[arg(long, default_value = "keys/spend.pk")]
        pk: PathBuf,
        #[arg(long, default_value = "policy.json")]
        policy: PathBuf,
        #[arg(long)]
        merchant: String,
        /// Payment amount in stroops.
        #[arg(long)]
        amount: u64,
        /// What the wallet has already paid today, in stroops (read it from the contract).
        #[arg(long)]
        spent_today: u64,
        /// The wallet's payment counter (read it from the contract).
        #[arg(long)]
        nonce: u64,
    },
}

/// Private policy file. Keep it off chain and out of version control.
#[derive(Serialize, Deserialize)]
struct PolicyFile {
    merchants: Vec<String>,
    per_payment_cap: String,
    daily_cap: String,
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
        Ok(Policy {
            merchants,
            per_payment_cap: self.per_payment_cap.parse()?,
            daily_cap: self.daily_cap.parse()?,
            salt: fr_from_hex(&self.salt)?,
        })
    }
}

fn check_address(a: &str) -> Result<()> {
    let ok = a.len() == 56 && (a.starts_with('G') || a.starts_with('C')) && a.chars().all(|c| c.is_ascii_uppercase() || ('2'..='7').contains(&c));
    if ok { Ok(()) } else { Err(format!("not a Stellar account or contract address: {a}").into()) }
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
    merchant_id: String,
    amount: String,
    spent_today: String,
    nonce: String,
}

fn main() {
    if let Err(e) = run(Cli::parse()) {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn run(cli: Cli) -> Result<()> {
    match cli.cmd {
        Cmd::Setup { out } => {
            fs::create_dir_all(&out)?;
            let (pk, vk) = zkpay::setup(&mut OsRng)?;
            let mut buf = Vec::new();
            pk.serialize_compressed(&mut buf)?;
            fs::write(out.join("spend.pk"), buf)?;
            fs::write(out.join("vk.json"), serde_json::to_string_pretty(&vk_json(&vk))?)?;
            println!("wrote {}/spend.pk and {}/vk.json", out.display(), out.display());
        }
        Cmd::NewPolicy { merchants, per_payment_cap, daily_cap, out } => {
            if per_payment_cap == 0 || daily_cap == 0 || per_payment_cap > daily_cap {
                return Err("caps must be above zero and the per-payment cap at most the daily cap".into());
            }
            let mut salt = [0u8; 32];
            OsRng.fill_bytes(&mut salt[1..]); // 248 random bits, always a valid field element
            let file = PolicyFile {
                merchants,
                per_payment_cap: per_payment_cap.to_string(),
                daily_cap: daily_cap.to_string(),
                salt: hex::encode(salt),
            };
            let policy = file.to_policy()?;
            fs::write(&out, serde_json::to_string_pretty(&file)?)?;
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
        Cmd::Prove { pk, policy, merchant, amount, spent_today, nonce } => {
            check_address(&merchant)?;
            let pk = ProvingKey::<Bn254>::deserialize_compressed(&fs::read(&pk)?[..])?;
            let p = load_policy(&policy)?;
            let (proof, public) = zkpay::prove(&pk, &p, merchant_id(&merchant), amount, spent_today, nonce, &mut OsRng)?;
            let out = ProveOutput {
                proof: ProofJson {
                    a: hex::encode(g1_bytes(&proof.a)),
                    b: hex::encode(g2_bytes(&proof.b)),
                    c: hex::encode(g1_bytes(&proof.c)),
                },
                commitment: hex::encode(fr_be(&public.commitment)),
                merchant_id: hex::encode(fr_be(&public.merchant)),
                amount: public.amount.to_string(),
                spent_today: public.spent_today.to_string(),
                nonce: public.nonce.to_string(),
            };
            println!("{}", serde_json::to_string(&out)?);
        }
    }
    Ok(())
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
        ic: vk.gamma_abc_g1.iter().map(|p| hex::encode(g1_bytes(p))).collect(),
    }
}
