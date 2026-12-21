#![no_std]
//! RUA wallet: a Soroban account an AI agent can spend from, only inside a
//! private policy the owner set.
//!
//! The owner stores a Poseidon commitment to the policy (approved merchants,
//! cap per payment, cap per UTC day). The policy itself never goes on chain.
//! Every `pay` call carries a Groth16 proof that the payment fits the policy.
//! The wallet builds the public inputs itself (commitment, merchant id,
//! amount, what it has paid today, its payment counter) and asks the verifier
//! contract to check the proof before any token moves. The counter makes every
//! proof good for exactly one payment.
//!
//! Every payment also carries a 32-byte reference, which the wallet emits in
//! its `paid` event and accepts only once. Merchants use it as a hash lock:
//! the reference is sha256(challenge + secret), where the merchant issued the
//! challenge and only the paying agent knows the secret. That lets a merchant
//! serve the payer and nobody who merely copied the public transaction hash.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token, vec, Address, BytesN, Env, Vec, U256,
};

/// Same layout as the verifier's `Proof`.
#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[contractclient(name = "VerifierClient")]
pub trait VerifierInterface {
    fn verify(env: Env, proof: Proof, public: Vec<U256>) -> bool;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The owner has paused agent payments.
    Paused = 1,
    /// Amount is zero, negative or too large for the circuit.
    BadAmount = 2,
    /// The proof does not show this payment fits the policy.
    ProofRejected = 3,
    /// Withdraw amount is zero or negative.
    BadWithdraw = 4,
    /// Policy commitment is not a BN254 scalar, so no proof could ever match it.
    BadCommitment = 5,
    /// This payment reference was already used by an earlier payment.
    ReferenceUsed = 6,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owner,
    Agent,
    Token,
    Verifier,
    Commitment,
    Paused,
    /// UTC day number of the last payment.
    Day,
    /// Amount paid on `Day`.
    Spent,
    /// Number of payments made so far. The next proof must be for this value.
    Nonce,
    /// A payment reference already used (temporary storage).
    Ref(BytesN<32>),
}

/// Snapshot of the wallet for dashboards and agents.
#[contracttype]
#[derive(Clone)]
pub struct Status {
    pub owner: Address,
    pub agent: Address,
    pub token: Address,
    pub verifier: Address,
    pub commitment: BytesN<32>,
    pub paused: bool,
    pub day: u64,
    pub spent_today: i128,
    pub nonce: u64,
    pub balance: i128,
}

#[contractevent(topics = ["paid"])]
pub struct Paid {
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub spent_today: i128,
    pub day: u64,
    pub nonce: u64,
    /// sha256(merchant challenge + agent secret), see the module docs.
    pub reference: BytesN<32>,
    /// Policy commitment the proof was checked against.
    pub commitment: BytesN<32>,
}

#[contractevent(topics = ["policy"])]
pub struct PolicyChanged {
    pub commitment: BytesN<32>,
}

#[contractevent(topics = ["agent"])]
pub struct AgentChanged {
    pub agent: Address,
}

#[contractevent(topics = ["paused"])]
pub struct PausedChanged {
    pub paused: bool,
}

#[contractevent(topics = ["withdraw"])]
pub struct Withdrawn {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

const DAY_SECONDS: u64 = 86_400;
const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND_TO: u32 = 500_000;
/// How long a used reference is remembered, in ledgers (about two days at 5 s).
/// Merchant challenges expire long before this.
const REF_TTL: u32 = 34_560;

#[contract]
pub struct Wallet;

#[contractimpl]
impl Wallet {
    pub fn __constructor(env: Env, owner: Address, agent: Address, token: Address, verifier: Address, commitment: BytesN<32>) {
        if !is_scalar(&commitment) {
            panic_with_error!(&env, Error::BadCommitment);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Owner, &owner);
        s.set(&DataKey::Agent, &agent);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Verifier, &verifier);
        s.set(&DataKey::Commitment, &commitment);
        s.set(&DataKey::Paused, &false);
        s.set(&DataKey::Day, &0u64);
        s.set(&DataKey::Spent, &0i128);
        s.set(&DataKey::Nonce, &0u64);
    }

    /// Agent pays `merchant` `amount` of the wallet token, with a proof that
    /// the payment fits the private policy. `reference` must not have been
    /// used before.
    pub fn pay(env: Env, merchant: Address, amount: i128, reference: BytesN<32>, proof: Proof) -> Result<(), Error> {
        let agent: Address = get(&env, &DataKey::Agent);
        agent.require_auth();
        bump(&env);

        if get::<bool>(&env, &DataKey::Paused) {
            return Err(Error::Paused);
        }
        if amount <= 0 || amount > u64::MAX as i128 {
            return Err(Error::BadAmount);
        }
        let ref_key = DataKey::Ref(reference.clone());
        if env.storage().temporary().has(&ref_key) {
            return Err(Error::ReferenceUsed);
        }

        let day = today(&env);
        let spent = spent_on(&env, day);
        let commitment: BytesN<32> = get(&env, &DataKey::Commitment);
        let nonce: u64 = get(&env, &DataKey::Nonce);

        let public = vec![
            &env,
            U256::from_be_bytes(&env, &commitment.clone().into()),
            U256::from_be_bytes(&env, &merchant_id(&env, &merchant).into()),
            U256::from_u128(&env, amount as u128),
            U256::from_u128(&env, spent as u128),
            U256::from_u128(&env, nonce as u128),
        ];
        let verifier = VerifierClient::new(&env, &get::<Address>(&env, &DataKey::Verifier));
        if !verifier.verify(&proof, &public) {
            return Err(Error::ProofRejected);
        }

        // Record the spend before moving money.
        let spent_today = spent + amount;
        env.storage().instance().set(&DataKey::Day, &day);
        env.storage().instance().set(&DataKey::Spent, &spent_today);
        env.storage().instance().set(&DataKey::Nonce, &(nonce + 1));
        env.storage().temporary().set(&ref_key, &true);
        env.storage().temporary().extend_ttl(&ref_key, REF_TTL, REF_TTL);

        let token = token::Client::new(&env, &get::<Address>(&env, &DataKey::Token));
        token.transfer(&env.current_contract_address(), &merchant, &amount);

        Paid { merchant, amount, spent_today, day, nonce, reference, commitment }.publish(&env);
        Ok(())
    }

    /// Owner replaces the policy. Takes effect on the next payment.
    pub fn set_policy(env: Env, commitment: BytesN<32>) -> Result<(), Error> {
        owner(&env).require_auth();
        bump(&env);
        if !is_scalar(&commitment) {
            return Err(Error::BadCommitment);
        }
        env.storage().instance().set(&DataKey::Commitment, &commitment);
        PolicyChanged { commitment }.publish(&env);
        Ok(())
    }

    /// Owner replaces the agent key.
    pub fn set_agent(env: Env, agent: Address) {
        owner(&env).require_auth();
        bump(&env);
        env.storage().instance().set(&DataKey::Agent, &agent);
        AgentChanged { agent }.publish(&env);
    }

    /// Owner stops or restarts agent payments.
    pub fn set_paused(env: Env, paused: bool) {
        owner(&env).require_auth();
        bump(&env);
        env.storage().instance().set(&DataKey::Paused, &paused);
        PausedChanged { paused }.publish(&env);
    }

    /// Owner moves funds out. Not limited by the policy.
    pub fn withdraw(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        owner(&env).require_auth();
        bump(&env);
        if amount <= 0 {
            return Err(Error::BadWithdraw);
        }
        let token = token::Client::new(&env, &get::<Address>(&env, &DataKey::Token));
        token.transfer(&env.current_contract_address(), &to, &amount);
        Withdrawn { to, amount }.publish(&env);
        Ok(())
    }

    /// Amount paid so far in the current UTC day. Agents read this before
    /// proving, since it is a public input.
    pub fn spent_today(env: Env) -> i128 {
        spent_on(&env, today(&env))
    }

    /// Whether a payment reference has been used (while it is remembered).
    pub fn reference_used(env: Env, reference: BytesN<32>) -> bool {
        env.storage().temporary().has(&DataKey::Ref(reference))
    }

    /// Payment counter the next proof must be made for.
    pub fn nonce(env: Env) -> u64 {
        get(&env, &DataKey::Nonce)
    }

    pub fn status(env: Env) -> Status {
        let token: Address = get(&env, &DataKey::Token);
        let balance = token::Client::new(&env, &token).balance(&env.current_contract_address());
        let day = today(&env);
        Status {
            owner: owner(&env),
            agent: get(&env, &DataKey::Agent),
            token,
            verifier: get(&env, &DataKey::Verifier),
            commitment: get(&env, &DataKey::Commitment),
            paused: get(&env, &DataKey::Paused),
            day,
            spent_today: spent_on(&env, day),
            nonce: get(&env, &DataKey::Nonce),
            balance,
        }
    }

    /// Field id the circuit uses for `merchant`: first 31 bytes of
    /// sha256(strkey), as a 32-byte big-endian number.
    pub fn merchant_id(env: Env, merchant: Address) -> BytesN<32> {
        merchant_id(&env, &merchant)
    }
}

fn merchant_id(env: &Env, merchant: &Address) -> BytesN<32> {
    let digest = env.crypto().sha256(&merchant.to_string().to_bytes()).to_array();
    let mut be = [0u8; 32];
    be[1..].copy_from_slice(&digest[..31]);
    BytesN::from_array(env, &be)
}

/// BN254 scalar field modulus r, big endian.
const FR_MODULUS: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

/// Big-endian byte strings of equal length compare like the numbers they hold.
fn is_scalar(commitment: &BytesN<32>) -> bool {
    commitment.to_array() < FR_MODULUS
}

fn today(env: &Env) -> u64 {
    env.ledger().timestamp() / DAY_SECONDS
}

fn spent_on(env: &Env, day: u64) -> i128 {
    if get::<u64>(env, &DataKey::Day) == day {
        get(env, &DataKey::Spent)
    } else {
        0
    }
}

fn owner(env: &Env) -> Address {
    get(env, &DataKey::Owner)
}

fn get<V: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey) -> V {
    env.storage().instance().get(key).expect("wallet is not set up")
}

fn bump(env: &Env) {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
