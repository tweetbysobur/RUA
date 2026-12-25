# Mandate protocol

A mandate lets one agent spend from the wallet, for one task, inside private rules and a public time window. This page lists what the contract stores, who may call what, and what always holds.

## Data and who can see it

Classes: PUB = public contract state, PRIV = owner and prover only, COM = inside the Poseidon commitment, DER = derived from chain state, RCPT = appears in receipts.

| Field | Type | Class | Where it lives | Notes |
| --- | --- | --- | --- | --- |
| mandate_id | u32 | PUB, RCPT | contract counter | Sequential per wallet. Collision-free by construction, no hashing needed |
| owner | Address | PUB | wallet instance | Wallet-level, not per mandate |
| agent | Address | PUB | mandate record | Fixed for the mandate's life. To change agent, revoke and create a new mandate |
| task_hash | 31 bytes | COM, PRIV | policy file | sha256 of "RUA2/task" + task label, first 31 bytes. Never on chain in clear |
| approved_merchants | up to 8 ids | COM, PRIV | policy file | sha256(strkey) first 31 bytes |
| per_payment_limit | u64, smallest unit of the token | COM, PRIV | policy file | |
| budget | u64, smallest unit | COM, PRIV | policy file | Cumulative ceiling, not escrow |
| salt | 248 bits | COM, PRIV | policy file | Fresh per mandate |
| policy_commitment | 32 bytes | PUB, RCPT | mandate record | Poseidon of the COM fields |
| valid_from, valid_until | u64 unix seconds, ledger time | PUB | mandate record | Checked by the contract, not the circuit |
| status | enum | PUB | mandate record | Active, Paused, Revoked, Completed |
| expired | bool | DER | computed | now >= valid_until |
| spent | i128, smallest unit | PUB, DER, RCPT | mandate record | Only the contract writes it |
| nonce | u64 | PUB, RCPT | mandate record | Payments made under this mandate |
| context | 31 bytes | DER, public input | computed | Binds network, wallet and mandate |

Trade-offs
- Expiry and status are public so the contract can enforce them without a proof and the dashboard can show them. Hiding expiry would need ledger time as a public input and gains little, since payment times are public anyway.
- spent is public because the contract must hold it. Anyone can already sum the transfers. Budget stays private, so "how close the agent is to its limit" stays private.
- The agent address is public because the contract must check its signature.

## Lifecycle

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#a06b00", "primaryTextColor": "#ffffff", "primaryBorderColor": "#a06b00", "lineColor": "#b5841a", "textColor": "#16140f", "edgeLabelBackground": "#fbf3dc"}}}%%
stateDiagram-v2
  [*] --> Scheduled: create, starts later
  [*] --> Active: create, starts now
  Scheduled --> Active: start time
  Active --> Paused: pause
  Paused --> Active: resume
  Active --> Revoked: revoke
  Paused --> Revoked: revoke
  Active --> Completed: complete
  Paused --> Completed: complete
  Active --> Expired: end time
  Paused --> Expired: end time
  Revoked --> [*]
  Completed --> [*]
  Expired --> [*]
```

Stored statuses are Active, Paused, Revoked and Completed. Scheduled and Expired are derived from ledger time. Revoked and Completed are terminal and have the same effect, the label only records why. Expired is terminal unless the owner extends valid_until while the mandate is not Revoked or Completed (set_mandate_window). The global wallet pause blocks every mandate without changing their statuses.

## Contract calls

The owner must sign these:

- create_mandate(agent, commitment, valid_from, valid_until) -> u32
- set_mandate_status(id, status) for Paused and Active
- revoke_mandate(id), complete_mandate(id)
- set_mandate_window(id, valid_until)
- replace_mandate_policy(id, commitment)
- set_paused(bool), withdraw(to, amount)
- propose_owner(new_owner), set_recovery(recovery: Option<Address>, delay_seconds: u64), cancel_recovery()

Others sign these:

- accept_owner() by the proposed owner
- start_recovery(new_owner), finish_recovery() by the recovery address
- pay(mandate_id, merchant, amount, reference, proof) by the mandate's agent

Anyone can read `mandate(id)`, `status()`, `context(id)`, `merchant_id(address)` and `reference_used(reference)`.

`pay` works in this exact order:

1. Load mandate or Err(NoMandate). mandate.agent.require_auth().
2. Wallet paused: Err(Paused). Status not Active: Err(MandateInactive). now < valid_from: Err(MandateNotStarted). now >= valid_until: Err(MandateExpired).
3. amount <= 0 or amount > u64::MAX: Err(BadAmount).
4. reference already in temporary storage: Err(ReferenceUsed).
5. public = [commitment, context(id), merchant_id(merchant), amount, spent, nonce]. verifier.verify(proof, public) false: Err(ProofRejected).
6. Write spent + amount, nonce + 1, and Ref(reference) in temporary storage for 34,560 ledgers, about 2 days.
7. token.transfer(wallet, merchant, amount). Failure reverts everything.
8. Emit paid, including the commitment used, so a receipt can be checked from the payment alone.

Wallet settings are in instance storage, mandates in persistent storage and references in temporary storage. A write or a payment extends a mandate's storage when little time is left. [Upkeep](operations.md#upkeep) covers the rest.

## Events

| Event | Topics | Data |
| --- | --- | --- |
| paid | "paid", merchant, mandate_id | amount, reference, spent, nonce, commitment |
| mandate_created | "mandate", id | agent, commitment, valid_from, valid_until |
| mandate_status | "mandate_status", id | status |
| mandate_window | "mandate_window", id | valid_until |
| mandate_policy | "mandate_policy", id | commitment |
| paused | "paused" | paused |
| withdraw | "withdraw", to | amount |
| owner_proposed, owner_changed | "owner_proposed", "owner_changed" | new owner |
| recovery_set | "recovery_set" | recovery address, delay |
| recovery_started | "recovery_started" | new owner, eta |
| recovery_cancelled | "recovery_cancelled" | new owner |

## What always holds

- INV-1 No transfer in pay unless verify returned true for inputs built from the mandate's current state.
- INV-2 For every mandate, spent never exceeds the committed budget (circuit C8 uses contract spent).
- INV-3 nonce increases by exactly 1 per successful pay. A proof is valid for one (network, wallet, mandate, nonce).
- INV-4 A reference is accepted at most once while its temporary entry lives, which is longer than any merchant challenge.
- INV-5 Revoked and Completed never change again.
- INV-6 Only the owner changes mandates, pause and withdraw. Only a mandate's agent pays under it.
- INV-7 Ownership moves only by accept_owner or by finish_recovery after the delay.
- INV-8 pay is one atomic invocation.

## Budget, races and funds

- Budget is a ceiling, not escrow. All mandates draw from the same wallet balance. If the balance runs out, transfer fails and the whole pay reverts.
- Two payments racing on one mandate use the same nonce, so only one lands. The other fails with ProofRejected and moves nothing.
- Revoke, complete or expire simply ends authority. There is nothing to return because nothing was reserved. The owner can withdraw at any time.
- Policy replacement changes the commitment, which voids every outstanding proof for that mandate. spent carries over.
- A wallet can hold many active mandates, and one agent can hold several.
