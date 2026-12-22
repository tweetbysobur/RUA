#![no_std]
//! RUA wallet v2: a Soroban account that AI agents spend from under
//! task-bound mandates the owner issues.
//!
//! A mandate names one agent, a validity window and a Poseidon commitment to a
//! private policy (approved merchants, limit per payment, total budget, task
//! label, salt). The policy itself never goes on chain. Every `pay` carries a
//! Groth16 proof that the payment fits the policy. The wallet builds the
//! public inputs itself (commitment, context, merchant id, amount, what the
//! mandate has spent, its payment counter) and asks the verifier contract to
//! check the proof before any token moves. The context binds the proof to
//! this network, this wallet and this mandate. The counter makes every proof
//! good for exactly one payment.
//!
//! Every payment also carries a 32-byte reference, emitted in the `paid` event
//! and accepted only once. Merchants use it as a hash lock: the reference is
//! sha256(challenge + secret), where the merchant issued the challenge and only
//! the paying agent knows the secret.
//!
//! Budgets are ceilings, not escrow. All mandates draw on the wallet balance.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token, vec,
    Address, Bytes, BytesN, Env, Vec, U256,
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
    /// The owner has paused all agent payments.
    Paused = 1,
    /// Amount is zero, negative or too large for the circuit.
    BadAmount = 2,
    /// The proof does not show this payment fits the mandate's policy.
    ProofRejected = 3,
    /// Withdraw amount is zero or negative.
    BadWithdraw = 4,
    /// Policy commitment is not a BN254 scalar, so no proof could ever match it.
    BadCommitment = 5,
    /// This payment reference was already used by an earlier payment.
    ReferenceUsed = 6,
    /// No mandate with this id.
    NoMandate = 7,
    /// The mandate is paused, revoked or completed.
    MandateInactive = 8,
    /// The mandate's window has not started.
    MandateNotStarted = 9,
    /// The mandate's window has ended.
    MandateExpired = 10,
    /// valid_until must be after valid_from and in the future.
    BadWindow = 11,
    /// That status change is not allowed.
    BadTransition = 12,
    /// No recovery is set up, or none is in progress.
    NoRecovery = 13,
    /// The recovery delay has not passed yet.
    RecoveryNotReady = 14,
    /// No owner change was proposed.
    NoPendingOwner = 15,
    /// A recovery is already in progress.
    RecoveryInProgress = 16,
    /// Recovery delay is below the minimum.
    BadDelay = 17,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum MandateStatus {
    Active = 0,
    Paused = 1,
    Revoked = 2,
    Completed = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Mandate {
    pub agent: Address,
    pub commitment: BytesN<32>,
    /// Unix seconds, ledger time. Payments allowed from here...
    pub valid_from: u64,
    /// ...until just before here.
    pub valid_until: u64,
    pub status: MandateStatus,
    /// Total paid under this mandate.
    pub spent: i128,
    /// Payments made under this mandate. The next proof must be for this value.
    pub nonce: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recovery {
    pub address: Address,
    /// Seconds between start_recovery and finish_recovery.
    pub delay: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingRecovery {
    pub new_owner: Address,
    /// Ledger time after which finish_recovery works.
    pub eta: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owner,
    PendingOwner,
    Recovery,
    PendingRecovery,
    Token,
    Verifier,
    Paused,
    /// Id the next mandate will get. Starts at 1.
    NextMandate,
    Mandate(u32),
    /// A payment reference already used (temporary storage).
    Ref(BytesN<32>),
}

/// Snapshot of the wallet for dashboards and agents.
#[contracttype]
#[derive(Clone)]
pub struct Status {
    pub owner: Address,
    pub pending_owner: Option<Address>,
    /// Recovery address, if one is set.
    pub recovery: Option<Address>,
    /// Recovery delay in seconds (0 when no recovery is set).
    pub recovery_delay: u64,
    /// Owner a recovery in progress would install.
    pub recovery_new_owner: Option<Address>,
    /// When that recovery can finish (0 when none is in progress).
    pub recovery_eta: u64,
    pub token: Address,
    pub verifier: Address,
    pub paused: bool,
    /// Number of mandates created so far. Ids run from 1 to this.
    pub mandates: u32,
    pub balance: i128,
}

#[contractevent(topics = ["paid"])]
pub struct Paid {
    #[topic]
    pub merchant: Address,
    #[topic]
    pub mandate: u32,
    pub amount: i128,
    /// Mandate total after this payment.
    pub spent: i128,
    pub nonce: u64,
    /// sha256(merchant challenge + agent secret), see the module docs.
    pub reference: BytesN<32>,
    /// Policy commitment the proof was checked against.
    pub commitment: BytesN<32>,
}

#[contractevent(topics = ["mandate"])]
pub struct MandateCreated {
    #[topic]
    pub id: u32,
    pub agent: Address,
    pub commitment: BytesN<32>,
    pub valid_from: u64,
    pub valid_until: u64,
}

#[contractevent(topics = ["mandate_status"])]
pub struct MandateStatusChanged {
    #[topic]
    pub id: u32,
    pub status: MandateStatus,
}

#[contractevent(topics = ["mandate_window"])]
pub struct MandateWindowChanged {
    #[topic]
    pub id: u32,
    pub valid_until: u64,
}

#[contractevent(topics = ["mandate_policy"])]
pub struct MandatePolicyChanged {
    #[topic]
    pub id: u32,
    pub commitment: BytesN<32>,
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

#[contractevent(topics = ["owner_proposed"])]
pub struct OwnerProposed {
    pub new_owner: Address,
}

#[contractevent(topics = ["owner_changed"])]
pub struct OwnerChanged {
    pub owner: Address,
}

#[contractevent(topics = ["recovery_set"])]
pub struct RecoverySet {
    pub recovery: Option<Address>,
    pub delay: u64,
}

#[contractevent(topics = ["recovery_started"])]
pub struct RecoveryStarted {
    pub new_owner: Address,
    pub eta: u64,
}

#[contractevent(topics = ["recovery_cancelled"])]
pub struct RecoveryCancelled {
    pub new_owner: Address,
}

const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND_TO: u32 = 500_000;
/// How long a used reference is remembered, in ledgers (about two days at 5 s).
/// Merchant challenges expire long before this.
const REF_TTL: u32 = 34_560;
/// Shortest recovery delay this testnet build accepts, in seconds. A wallet
/// holding real funds should use days.
pub const MIN_RECOVERY_DELAY: u64 = 600;

#[contract]
pub struct Wallet;

#[contractimpl]
impl Wallet {
    pub fn __constructor(env: Env, owner: Address, token: Address, verifier: Address) {
        let s = env.storage().instance();
        s.set(&DataKey::Owner, &owner);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Verifier, &verifier);
        s.set(&DataKey::Paused, &false);
        s.set(&DataKey::NextMandate, &1u32);
    }

    // ----- Mandates (owner) -----

    /// Issue a mandate to `agent`. Returns its id.
    pub fn create_mandate(
        env: Env,
        agent: Address,
        commitment: BytesN<32>,
        valid_from: u64,
        valid_until: u64,
    ) -> Result<u32, Error> {
        owner(&env).require_auth();
        bump(&env);
        if !is_scalar(&commitment) {
            return Err(Error::BadCommitment);
        }
        if valid_until <= valid_from || valid_until <= now(&env) {
            return Err(Error::BadWindow);
        }
        let id: u32 = get(&env, &DataKey::NextMandate);
        env.storage()
            .instance()
            .set(&DataKey::NextMandate, &(id + 1));
        let m = Mandate {
            agent: agent.clone(),
            commitment: commitment.clone(),
            valid_from,
            valid_until,
            status: MandateStatus::Active,
            spent: 0,
            nonce: 0,
        };
        put_mandate(&env, id, &m);
        MandateCreated {
            id,
            agent,
            commitment,
            valid_from,
            valid_until,
        }
        .publish(&env);
        Ok(id)
    }

    /// Pause (status Paused) or resume (status Active) a mandate.
    pub fn set_mandate_status(env: Env, id: u32, status: MandateStatus) -> Result<(), Error> {
        owner(&env).require_auth();
        let mut m = load_mandate(&env, id)?;
        let allowed = matches!(
            (m.status, status),
            (MandateStatus::Active, MandateStatus::Paused)
                | (MandateStatus::Paused, MandateStatus::Active)
        );
        if !allowed {
            return Err(Error::BadTransition);
        }
        m.status = status;
        put_mandate(&env, id, &m);
        MandateStatusChanged { id, status }.publish(&env);
        Ok(())
    }

    /// End a mandate for good. Outstanding proofs stop working.
    pub fn revoke_mandate(env: Env, id: u32) -> Result<(), Error> {
        end_mandate(&env, id, MandateStatus::Revoked)
    }

    /// Mark a mandate's task finished. Same effect as revoke.
    pub fn complete_mandate(env: Env, id: u32) -> Result<(), Error> {
        end_mandate(&env, id, MandateStatus::Completed)
    }

    /// Move a mandate's end time, earlier or later.
    pub fn set_mandate_window(env: Env, id: u32, valid_until: u64) -> Result<(), Error> {
        owner(&env).require_auth();
        let mut m = load_mandate(&env, id)?;
        if is_terminal(m.status) {
            return Err(Error::BadTransition);
        }
        if valid_until <= m.valid_from {
            return Err(Error::BadWindow);
        }
        m.valid_until = valid_until;
        put_mandate(&env, id, &m);
        MandateWindowChanged { id, valid_until }.publish(&env);
        Ok(())
    }

    /// Replace a mandate's policy. Voids every proof made under the old one.
    pub fn replace_mandate_policy(env: Env, id: u32, commitment: BytesN<32>) -> Result<(), Error> {
        owner(&env).require_auth();
        let mut m = load_mandate(&env, id)?;
        if is_terminal(m.status) {
            return Err(Error::BadTransition);
        }
        if !is_scalar(&commitment) {
            return Err(Error::BadCommitment);
        }
        m.commitment = commitment.clone();
        put_mandate(&env, id, &m);
        MandatePolicyChanged { id, commitment }.publish(&env);
        Ok(())
    }

    // ----- Payments (agent) -----

    /// The mandate's agent pays `merchant` `amount` of the wallet token, with
    /// a proof that the payment fits the mandate's private policy.
    /// `reference` must not have been used before.
    pub fn pay(
        env: Env,
        mandate_id: u32,
        merchant: Address,
        amount: i128,
        reference: BytesN<32>,
        proof: Proof,
    ) -> Result<(), Error> {
        let mut m = load_mandate(&env, mandate_id)?;
        m.agent.require_auth();
        if get::<bool>(&env, &DataKey::Paused) {
            return Err(Error::Paused);
        }
        if m.status != MandateStatus::Active {
            return Err(Error::MandateInactive);
        }
        let t = now(&env);
        if t < m.valid_from {
            return Err(Error::MandateNotStarted);
        }
        if t >= m.valid_until {
            return Err(Error::MandateExpired);
        }
        if amount <= 0 || amount > u64::MAX as i128 {
            return Err(Error::BadAmount);
        }
        let ref_key = DataKey::Ref(reference.clone());
        if env.storage().temporary().has(&ref_key) {
            return Err(Error::ReferenceUsed);
        }

        let public = vec![
            &env,
            U256::from_be_bytes(&env, &m.commitment.clone().into()),
            U256::from_be_bytes(&env, &context(&env, mandate_id).into()),
            U256::from_be_bytes(&env, &merchant_id(&env, &merchant).into()),
            U256::from_u128(&env, amount as u128),
            U256::from_u128(&env, m.spent as u128),
            U256::from_u128(&env, m.nonce as u128),
        ];
        let verifier = VerifierClient::new(&env, &get::<Address>(&env, &DataKey::Verifier));
        if !verifier.verify(&proof, &public) {
            return Err(Error::ProofRejected);
        }

        // Record the spend before moving money.
        let nonce = m.nonce;
        m.spent += amount;
        m.nonce += 1;
        put_mandate(&env, mandate_id, &m);
        env.storage().temporary().set(&ref_key, &true);
        env.storage()
            .temporary()
            .extend_ttl(&ref_key, REF_TTL, REF_TTL);

        let token = token::Client::new(&env, &get::<Address>(&env, &DataKey::Token));
        token.transfer(&env.current_contract_address(), &merchant, &amount);

        Paid {
            merchant,
            mandate: mandate_id,
            amount,
            spent: m.spent,
            nonce,
            reference,
            commitment: m.commitment,
        }
        .publish(&env);
        Ok(())
    }

    // ----- Wallet controls (owner) -----

    /// Owner stops or restarts all agent payments.
    pub fn set_paused(env: Env, paused: bool) {
        owner(&env).require_auth();
        bump(&env);
        env.storage().instance().set(&DataKey::Paused, &paused);
        PausedChanged { paused }.publish(&env);
    }

    /// Owner moves funds out. Not limited by any mandate.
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

    // ----- Ownership and recovery -----

    /// Step 1 of an owner change. The new owner must accept.
    pub fn propose_owner(env: Env, new_owner: Address) {
        owner(&env).require_auth();
        bump(&env);
        env.storage()
            .instance()
            .set(&DataKey::PendingOwner, &new_owner);
        OwnerProposed { new_owner }.publish(&env);
    }

    /// Step 2 of an owner change, signed by the proposed owner.
    pub fn accept_owner(env: Env) -> Result<(), Error> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingOwner)
            .ok_or(Error::NoPendingOwner)?;
        pending.require_auth();
        bump(&env);
        set_owner(&env, &pending);
        Ok(())
    }

    /// Owner sets the recovery address and its delay in seconds, or removes
    /// it with `None`. Cancels any recovery in progress.
    pub fn set_recovery(env: Env, recovery: Option<Address>, delay: u64) -> Result<(), Error> {
        owner(&env).require_auth();
        bump(&env);
        let s = env.storage().instance();
        match &recovery {
            Some(_) if delay < MIN_RECOVERY_DELAY => return Err(Error::BadDelay),
            Some(address) => s.set(
                &DataKey::Recovery,
                &Recovery {
                    address: address.clone(),
                    delay,
                },
            ),
            None => s.remove(&DataKey::Recovery),
        }
        s.remove(&DataKey::PendingRecovery);
        RecoverySet {
            recovery,
            delay: if s.has(&DataKey::Recovery) { delay } else { 0 },
        }
        .publish(&env);
        Ok(())
    }

    /// Recovery address starts moving ownership to `new_owner`. Pauses all
    /// agent payments. The owner can cancel until the delay passes.
    pub fn start_recovery(env: Env, new_owner: Address) -> Result<(), Error> {
        let r: Recovery = env
            .storage()
            .instance()
            .get(&DataKey::Recovery)
            .ok_or(Error::NoRecovery)?;
        r.address.require_auth();
        bump(&env);
        let s = env.storage().instance();
        if s.has(&DataKey::PendingRecovery) {
            return Err(Error::RecoveryInProgress);
        }
        let eta = now(&env) + r.delay;
        s.set(
            &DataKey::PendingRecovery,
            &PendingRecovery {
                new_owner: new_owner.clone(),
                eta,
            },
        );
        s.set(&DataKey::Paused, &true);
        PausedChanged { paused: true }.publish(&env);
        RecoveryStarted { new_owner, eta }.publish(&env);
        Ok(())
    }

    /// Owner stops a recovery. Payments stay paused until the owner resumes them.
    pub fn cancel_recovery(env: Env) -> Result<(), Error> {
        owner(&env).require_auth();
        bump(&env);
        let s = env.storage().instance();
        let p: PendingRecovery = s.get(&DataKey::PendingRecovery).ok_or(Error::NoRecovery)?;
        s.remove(&DataKey::PendingRecovery);
        RecoveryCancelled {
            new_owner: p.new_owner,
        }
        .publish(&env);
        Ok(())
    }

    /// Recovery address completes the owner change after the delay.
    pub fn finish_recovery(env: Env) -> Result<(), Error> {
        let r: Recovery = env
            .storage()
            .instance()
            .get(&DataKey::Recovery)
            .ok_or(Error::NoRecovery)?;
        r.address.require_auth();
        bump(&env);
        let p: PendingRecovery = env
            .storage()
            .instance()
            .get(&DataKey::PendingRecovery)
            .ok_or(Error::NoRecovery)?;
        if now(&env) < p.eta {
            return Err(Error::RecoveryNotReady);
        }
        set_owner(&env, &p.new_owner);
        Ok(())
    }

    // ----- Views -----

    pub fn mandate(env: Env, id: u32) -> Result<Mandate, Error> {
        load_mandate(&env, id)
    }

    pub fn status(env: Env) -> Status {
        let s = env.storage().instance();
        let token: Address = get(&env, &DataKey::Token);
        let balance = token::Client::new(&env, &token).balance(&env.current_contract_address());
        let next: u32 = get(&env, &DataKey::NextMandate);
        let recovery: Option<Recovery> = s.get(&DataKey::Recovery);
        let pending: Option<PendingRecovery> = s.get(&DataKey::PendingRecovery);
        Status {
            owner: owner(&env),
            pending_owner: s.get(&DataKey::PendingOwner),
            recovery: recovery.as_ref().map(|r| r.address.clone()),
            recovery_delay: recovery.map(|r| r.delay).unwrap_or(0),
            recovery_new_owner: pending.as_ref().map(|p| p.new_owner.clone()),
            recovery_eta: pending.map(|p| p.eta).unwrap_or(0),
            token,
            verifier: get(&env, &DataKey::Verifier),
            paused: get(&env, &DataKey::Paused),
            mandates: next - 1,
            balance,
        }
    }

    /// Whether a payment reference has been used (while it is remembered).
    pub fn reference_used(env: Env, reference: BytesN<32>) -> bool {
        env.storage().temporary().has(&DataKey::Ref(reference))
    }

    /// Field id the circuit uses for `merchant`: first 31 bytes of
    /// sha256(strkey), as a 32-byte big-endian number.
    pub fn merchant_id(env: Env, merchant: Address) -> BytesN<32> {
        merchant_id(&env, &merchant)
    }

    /// Context public input for a mandate of this wallet on this network.
    pub fn context(env: Env, mandate_id: u32) -> BytesN<32> {
        context(&env, mandate_id)
    }
}

fn sha256_248(env: &Env, data: &Bytes) -> BytesN<32> {
    let digest = env.crypto().sha256(data).to_array();
    let mut be = [0u8; 32];
    be[1..].copy_from_slice(&digest[..31]);
    BytesN::from_array(env, &be)
}

fn merchant_id(env: &Env, merchant: &Address) -> BytesN<32> {
    sha256_248(env, &merchant.to_string().to_bytes())
}

/// sha256("RUA2/ctx" + network id + wallet strkey + mandate id as 4 bytes big endian), first 31 bytes.
fn context(env: &Env, mandate_id: u32) -> BytesN<32> {
    let mut data = Bytes::from_slice(env, b"RUA2/ctx");
    data.append(&env.ledger().network_id().into());
    data.append(&env.current_contract_address().to_string().to_bytes());
    data.append(&Bytes::from_array(env, &mandate_id.to_be_bytes()));
    sha256_248(env, &data)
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

fn is_terminal(s: MandateStatus) -> bool {
    matches!(s, MandateStatus::Revoked | MandateStatus::Completed)
}

fn end_mandate(env: &Env, id: u32, status: MandateStatus) -> Result<(), Error> {
    owner(env).require_auth();
    let mut m = load_mandate(env, id)?;
    if is_terminal(m.status) {
        return Err(Error::BadTransition);
    }
    m.status = status;
    put_mandate(env, id, &m);
    MandateStatusChanged { id, status }.publish(env);
    Ok(())
}

fn load_mandate(env: &Env, id: u32) -> Result<Mandate, Error> {
    let key = DataKey::Mandate(id);
    let m: Mandate = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(Error::NoMandate)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    Ok(m)
}

fn put_mandate(env: &Env, id: u32, m: &Mandate) {
    let key = DataKey::Mandate(id);
    env.storage().persistent().set(&key, m);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn set_owner(env: &Env, new_owner: &Address) {
    let s = env.storage().instance();
    s.set(&DataKey::Owner, new_owner);
    s.remove(&DataKey::PendingOwner);
    s.remove(&DataKey::PendingRecovery);
    OwnerChanged {
        owner: new_owner.clone(),
    }
    .publish(env);
}

fn now(env: &Env) -> u64 {
    env.ledger().timestamp()
}

fn owner(env: &Env) -> Address {
    get(env, &DataKey::Owner)
}

fn get<V: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey) -> V {
    env.storage()
        .instance()
        .get(key)
        .expect("wallet is not set up")
}

/// Extends the wallet's own lifetime. Only owner calls use it, so the owner
/// pays that rent. A payment pays rent only for its own small records: the
/// mandate entry and the one-use reference.
fn bump(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
