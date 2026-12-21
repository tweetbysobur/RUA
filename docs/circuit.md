# ZK circuit v2

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 6. ZK circuit specification (v2)

### 6.1 Inputs

In this document, a + b between byte strings means a followed by b.

Public inputs, in order, built by the contract

| # | Name | Range | Source in contract |
| --- | --- | --- | --- |
| 0 | commitment | < r | mandate.commitment |
| 1 | context | < 2^248 | first 31 bytes of sha256 of "RUA2/ctx" + network_id + wallet strkey + mandate_id as 4 bytes big endian |
| 2 | merchant_id | < 2^248 | first 31 bytes of sha256(merchant strkey), unchanged |
| 3 | amount | 1 to 2^64 - 1 | call argument |
| 4 | spent | 0 to 2^64 - 1 | mandate.spent |
| 5 | nonce | 0 to 2^64 - 1 | mandate.nonce |

network_id is the ledger's network id, sha256 of the network passphrase. The prover computes it from the passphrase in its config.

Private inputs: merchants[8], per_payment_limit, budget, task_hash, salt.

### 6.2 Commitment

Poseidon sponge on BN254, same parameters as today (width 3, rate 2, alpha 5, 8 full and 57 partial rounds, arkworks Grain LFSR constants). Absorb, in order:
[TAG2 = 0x52554132 ("RUA2"), m0 .. m7, per_payment_limit, budget, task_hash, salt], then squeeze one element.

The new tag keeps v1 and v2 commitments apart. Empty merchant slots are zero. Policy files store all values as decimal or hex strings and are parsed into field elements in one function shared by the CLI and the prover.

### 6.3 Public and private data boundary

```mermaid
flowchart LR
  subgraph Private[Owner and prover only]
    M8[merchants 0..7]
    PL[per_payment_limit]
    BU[budget]
    TH[task_hash]
    SA[salt]
  end
  subgraph Public[Built by the contract from its state]
    CM[commitment]
    CX[context: network, wallet, mandate]
    MI[merchant_id]
    AM[amount]
    SP[spent]
    NO[nonce]
  end
  Private --> C[Circuit v2]
  Public --> C
  C --> PR[Groth16 proof]
  PR --> V[Verifier contract]
  Public --> V
```

### 6.4 Constraints

- C1 Poseidon(private fields) == commitment.
- C2 merchant_id != 0.
- C3 product over i of (merchant_id - m_i) == 0.
- C4 amount, spent, nonce, per_payment_limit, budget each decompose into 64 bits.
- C5 context decomposes into 248 bits. This puts the input into a constraint, so nothing relies on how the reduction handles unused inputs.
- C6 amount - 1 decomposes into 64 bits (amount >= 1).
- C7 per_payment_limit - amount decomposes into 64 bits (amount <= limit).
- C8 budget - spent - amount decomposes into 64 bits (spent + amount <= budget).

Why the range checks are sound: every term is below 2^64, so a negative difference wraps to near r (about 2^254) and cannot decompose into 64 bits.

Expiry, status and agent identity are not in the circuit. The contract checks them directly before verifying (decision D-6). The agent is bound through the mandate record, which cannot change its agent.

### 6.5 Binding and invalidation

| Change | Why old proofs fail |
| --- | --- |
| Another payment on the mandate | nonce and spent changed |
| Policy replaced | commitment changed |
| Other wallet, other mandate, other network | context changed |
| Revoked, completed, paused, expired | contract stops before verify |
| Same policy file reused on another wallet | context differs, and a fresh salt per mandate keeps commitments unlinkable |

### 6.6 Host and circuit consistency

- merchant_id, context and task_hash are computed by one Rust module used by zkpay and the prover, and by the contract in Soroban. Tests compare the contract's context() and merchant_id() views with zkpay output for fixed vectors.
- Point and scalar encodings stay as today (G1 64 bytes, G2 128 bytes, big-endian scalars).

### 6.7 Size and trusted setup

- The current circuit has 7,860 constraints, mostly from the generic comparisons. v2 replaces them with 64-bit decompositions and adds one Poseidon round of absorption. Estimate: well under 8,192, possibly under 4,096. This is an estimate and must be measured in task T3.
- If it fits, keys come from the same Hermez powersOfTau28_hez_final_13.ptau. If not, use powersOfTau28_hez_final_14.ptau from the same Hermez ceremony, checking its BLAKE2b against the snarkjs README before use. ceremony.rs already accepts a larger file.
- The current keys cannot be reused. A new circuit means a new proving and verifying key, so phase 2 restarts with zkpay ceremony init.
- Contributor set stays the same: one GitHub Actions run and the build workspace. Both are on the builder's side. Anyone who learned both secrets could forge proofs for this circuit. The README, dashboard footer and demo output will say: "Testnet keys. Phase 2 contributions came from the builder's own environments and are not independent."
- No production keys are made in this delivery.

### 6.8 Negative test vectors

| Vector | Expected |
| --- | --- |
| Input equal to r or above | verifier returns false |
| Wrong input count | false |
| amount 0, amount 2^64 | contract BadAmount before verify |
| Proof for wallet A presented to wallet B with same policy | ProofRejected |
| Proof for mandate 1 presented on mandate 2 | ProofRejected |
| Proof made with another agent's mandate id | ProofRejected or auth failure |
| Merchant not on list, zero merchant id | no proof (prover refuses, circuit unsatisfiable) |
| Over per-payment limit | no proof |
| spent + amount over budget | no proof, and a forced proof with stale spent fails on chain |
| Expired, revoked, completed, paused mandate | MandateExpired or MandateInactive before verify |
| Replay after a payment | ProofRejected |
| Proof made before policy replacement | ProofRejected |
