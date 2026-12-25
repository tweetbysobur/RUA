# ZK circuit

The circuit proves one sentence: this payment fits the policy behind this commitment. It says nothing else about the policy. The code is in [`zk/src/lib.rs`](../zk/src/lib.rs).

## Inputs

On this page, a + b between byte strings means a followed by b.

The contract builds the public inputs, in this order:

| # | Name | Range | Source in contract |
| --- | --- | --- | --- |
| 0 | commitment | < r | mandate.commitment |
| 1 | context | < 2^248 | first 31 bytes of sha256 of "RUA2/ctx" + network_id + wallet strkey + mandate_id as 4 bytes big endian |
| 2 | merchant_id | < 2^248 | first 31 bytes of sha256(merchant strkey) |
| 3 | amount | 1 to 2^64 - 1 | call argument |
| 4 | spent | 0 to 2^64 - 1 | mandate.spent |
| 5 | nonce | 0 to 2^64 - 1 | mandate.nonce |

network_id is the ledger's network id, sha256 of the network passphrase. The prover computes it from the passphrase in its config.

Private inputs: merchants[8], per_payment_limit, budget, task_hash, salt.

## Commitment

Poseidon sponge on BN254, parameters (width 3, rate 2, alpha 5, 8 full and 57 partial rounds, arkworks Grain LFSR constants). Absorb, in order:
[TAG2 = 0x52554132 ("RUA2"), m0 .. m7, per_payment_limit, budget, task_hash, salt], then squeeze one element.

The tag keeps these commitments apart from any other use of Poseidon. Empty merchant slots are zero. Policy files store all values as decimal or hex strings and are parsed into field elements in one function shared by the CLI and the prover.

## What is private and what is public

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#a06b00", "primaryTextColor": "#ffffff", "primaryBorderColor": "#a06b00", "lineColor": "#b5841a", "titleColor": "#16140f", "clusterBkg": "#fbf3dc", "clusterBorder": "#b5841a", "edgeLabelBackground": "#a06b00"}}}%%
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
  Private --> C[Circuit]
  Public --> C
  C --> PR[Groth16 proof]
  PR --> V[Verifier contract]
  Public --> V
```

## Constraints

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

## When an old proof stops working

| Change | Why old proofs fail |
| --- | --- |
| Another payment on the mandate | nonce and spent changed |
| Policy replaced | commitment changed |
| Other wallet, other mandate, other network | context changed |
| Revoked, completed, paused, expired | contract stops before verify |
| Same policy file reused on another wallet | context differs, and a fresh salt per mandate keeps commitments unlinkable |

## Same numbers in the contract and the prover

- merchant_id, context and task_hash are computed by one Rust module used by zkpay and the prover, and by the contract in Soroban. Tests compare the contract's context() and merchant_id() views with zkpay output for fixed vectors.
- Points and scalars use the contract's encoding: G1 in 64 bytes, G2 in 128 bytes, scalars big endian.

## Size and keys

- The circuit has 2,474 constraints. Comparisons use 64-bit decompositions.
- Keys come from the public Hermez `powersOfTau28_hez_final_13.ptau`, with its BLAKE2b checked against the hash published by snarkjs.
- Phase 2 has two contributions, both from the builder. They are not independent, so these are testnet keys. [Keys](../keys/README.md) explains it and shows how to check them.
- A changed circuit needs new keys, so phase 2 restarts with `zkpay ceremony init`.

## What must fail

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
