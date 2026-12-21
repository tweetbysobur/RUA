# Mandate protocol

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 5. Mandate protocol specification

### 5.1 Data model and privacy classes

Classes: PUB = public contract state, PRIV = owner and prover only, COM = inside the Poseidon commitment, DER = derived from chain state, RCPT = appears in receipts.

| Field | Type | Class | Where it lives | Notes |
| --- | --- | --- | --- | --- |
| mandate_id | u32 | PUB, RCPT | contract counter | Sequential per wallet. Collision-free by construction, no hashing needed |
| owner | Address | PUB | wallet instance | Wallet-level, not per mandate |
| agent | Address | PUB | mandate record | Fixed for the mandate's life. To change agent, revoke and create a new mandate |
| task_id_hash | 31 bytes | COM, PRIV | policy file | sha256 of "RUA2/task" + task label, first 31 bytes. Never on chain in clear |
| approved_merchants | up to 8 ids | COM, PRIV | policy file | sha256(strkey) first 31 bytes, same as today |
| per_payment_limit | u64 stroops | COM, PRIV | policy file | |
| budget | u64 stroops | COM, PRIV | policy file | Cumulative ceiling, not escrow |
| salt | 248 bits | COM, PRIV | policy file | Fresh per mandate |
| policy_commitment | 32 bytes | PUB, RCPT | mandate record | Poseidon of the COM fields |
| valid_from, valid_until | u64 unix seconds, ledger time | PUB | mandate record | Checked by the contract, not the circuit |
| status | enum | PUB | mandate record | Active, Paused, Revoked, Completed |
| expired | bool | DER | computed | now >= valid_until |
| spent | i128 stroops | PUB, DER, RCPT | mandate record | Only the contract writes it |
| nonce | u64 | PUB, RCPT | mandate record | Payments made under this mandate |
| context | 31 bytes | DER, public input | computed | Binds network, wallet and mandate |

Trade-offs
- Expiry and status are public so the contract can enforce them without a proof and the dashboard can show them. Hiding expiry would need ledger time as a public input and gains little, since payment times are public anyway.
- spent is public because the contract must hold it. Anyone can already sum the transfers. Budget stays private, so "how close the agent is to its limit" stays private.
- The agent address is public because the contract must check its signature.

### 5.2 Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Scheduled: create_mandate (valid_from in future)
  [*] --> Active: create_mandate (valid_from <= now)
  Scheduled --> Active: time reaches valid_from (derived)
  Active --> Paused: set_mandate_status(Paused)
  Paused --> Active: set_mandate_status(Active)
  Active --> Revoked: revoke
  Paused --> Revoked: revoke
  Active --> Completed: complete
  Paused --> Completed: complete
  Active --> Expired: time reaches valid_until (derived)
  Paused --> Expired: time reaches valid_until (derived)
  Revoked --> [*]
  Completed --> [*]
  Expired --> [*]
```

Stored statuses are Active, Paused, Revoked and Completed. Scheduled and Expired are derived from ledger time. Revoked and Completed are terminal and have the same effect, the label only records why. Expired is terminal unless the owner extends valid_until while the mandate is not Revoked or Completed (set_mandate_window). The global wallet pause blocks every mandate without changing their statuses.

### 5.3 Contract interface (wallet v2)

Owner calls (owner.require_auth)
- create_mandate(agent, commitment, valid_from, valid_until) -> u32
- set_mandate_status(id, status) for Paused and Active
- revoke_mandate(id), complete_mandate(id)
- set_mandate_window(id, valid_until)
- replace_mandate_policy(id, commitment)
- set_paused(bool), withdraw(to, amount)
- propose_owner(new_owner), set_recovery(recovery: Option<Address>, delay_seconds: u64), cancel_recovery()

Other calls
- accept_owner() by the proposed owner
- start_recovery(new_owner), finish_recovery() by the recovery address
- pay(mandate_id, merchant, amount, reference, proof) by the mandate's agent

Views: mandate(id), mandate_count(), status(), context(id), merchant_id(address), reference_used(reference)

pay, in this exact order
1. Load mandate or Err(NoMandate). mandate.agent.require_auth().
2. Wallet paused: Err(Paused). Status not Active: Err(MandateInactive). now < valid_from: Err(MandateNotStarted). now >= valid_until: Err(MandateExpired).
3. amount <= 0 or amount > u64::MAX: Err(BadAmount).
4. reference already in temporary storage: Err(ReferenceUsed).
5. public = [commitment, context(id), merchant_id(merchant), amount, spent, nonce]. verifier.verify(proof, public) false: Err(ProofRejected).
6. Write spent + amount, nonce + 1, temporary Ref(reference) with TTL of at least one day of ledgers.
7. token.transfer(wallet, merchant, amount). Failure reverts everything.
8. Emit paid, including the commitment used, so a receipt can be checked from the payment alone.

Storage: instance for wallet settings, persistent for Mandate(id) (TTL bumped on every write and on pay), temporary for Ref(reference).

Events

| Event | Topics | Data |
| --- | --- | --- |
| paid | "paid", merchant, mandate_id | amount, reference, spent, nonce, commitment |
| mandate_created | "mandate", id | agent, commitment, valid_from, valid_until |
| mandate_status | "mandate_status", id | status |
| mandate_window | "mandate_window", id | valid_until |
| mandate_policy | "mandate_policy", id | commitment |
| paused, withdraw | as today | as today |
| owner_proposed, owner_changed | "owner", new owner | |
| recovery_set, recovery_started, recovery_cancelled | "recovery" | new owner, eta |

### 5.4 Invariants

- INV-1 No transfer in pay unless verify returned true for inputs built from the mandate's current state.
- INV-2 For every mandate, spent never exceeds the committed budget (circuit C8 uses contract spent).
- INV-3 nonce increases by exactly 1 per successful pay. A proof is valid for one (network, wallet, mandate, nonce).
- INV-4 A reference is accepted at most once while its temporary entry lives, which is longer than any merchant challenge.
- INV-5 Revoked and Completed never change again.
- INV-6 Only the owner changes mandates, pause and withdraw. Only a mandate's agent pays under it.
- INV-7 Ownership moves only by accept_owner or by finish_recovery after the delay.
- INV-8 pay is one atomic invocation.

### 5.5 Budget, races and funds

- Budget is a ceiling, not escrow. All mandates draw from the same wallet balance. If the balance runs out, transfer fails and the whole pay reverts.
- Two payments racing on one mandate use the same nonce, so only one lands. The other fails with ProofRejected and moves nothing.
- Revoke, complete or expire simply ends authority. There is nothing to return because nothing was reserved. The owner can withdraw at any time.
- Policy replacement changes the commitment, which voids every outstanding proof for that mandate. spent carries over.
- A wallet can hold many active mandates, and one agent can hold several. The old wallet-wide agent and daily cap are replaced by mandates (decision D-4).
