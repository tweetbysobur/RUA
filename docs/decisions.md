# Decision log

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 15. Decision log

| ID | Decision | Alternatives rejected | Reason |
| --- | --- | --- | --- |
| D-1 | Recommended scope, delegation deferred | Fixes only, full roadmap | Owner decision |
| D-2 | New wallet v2 deployment | Upgrade in place | Current contracts have no upgrade path |
| D-3 | Sequential mandate ids | Hash ids | Collision-free and cheaper |
| D-4 | Mandates replace the wallet-wide agent and daily cap | Keep both models | One authority model. A short mandate window covers a time-boxed budget. Open question Q-1 |
| D-5 | Context (network, wallet, mandate) as a public input, not inside the commitment | Commitment includes wallet | Commitment can be made before the mandate id exists, and binding is equally strong |
| D-6 | Expiry and status checked by the contract, not the circuit | Prove expiry against ledger time | Public anyway, simpler circuit, enforceable without a proof |
| D-7 | Hash-locked reference sha256(c + k) | Plain reference, agent signature over challenge | Plain is copyable. Signatures need key-type handling for contract accounts |
| D-8 | Reference uniqueness enforced on chain | Merchant only | Also gives the agent idempotent retries |
| D-9 | Agent refuses above its ceiling, no interactive confirm | Prompt the owner | Agents run unattended |
| D-10 | Recovery delay minimum 10 minutes on testnet | Days | Demo and tests must finish. Production would use days |
| D-11 | Same ceremony process and contributors, disclosed | Independent contributors | Owner decision for this delivery |
| D-12 | Mandate creation: zkpay CLI makes the policy and commitment, dashboard creates the mandate | In-browser Poseidon | Keeps policy on the owner's disk and avoids a second Poseidon implementation. Open question Q-3 |
| D-13 | One script, no Docker | Docker | Owner decision |
| D-14 | Merchant store as JSON file with atomic rename | SQLite | No new dependency, enough for a demo merchant |
| D-15 | Payment exact amount, not "at least" | At least the price | Removes resource-swap ambiguity (I-9) |

Unresolved questions (with the default used if there is no answer)

- Q-1 Drop the daily cap in favour of mandates? Default: yes.
- Q-2 Recovery minimum delay 10 minutes for testnet? Default: yes.
- Q-3 Mandate creation through CLI plus dashboard paste? Default: yes.
- Q-4 Should T0 commit these Phase 1 documents into docs/ in the repo? Default: yes, with no tool or AI names in them.
- Q-5 Gate D deployment: needs an explicit yes before any testnet deploy or transaction, expected around 27 December.
