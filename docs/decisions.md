# Decision log

The choices that shaped RUA, and why.

| ID | Decision | Reason |
| --- | --- | --- |
| D-1 | Mandates, receipts and alerts are the core | Keeps one clear authority model |
| D-2 | A new deployment for each version of the contracts | Nobody, not even the owner, can change the code behind a wallet |
| D-3 | Sequential mandate ids | Collision-free and cheaper |
| D-4 | Every agent pays under a mandate of its own | One set of rules for each agent. A short mandate window covers a time-boxed budget. |
| D-5 | Context (network, wallet, mandate) as a public input, not inside the commitment | Commitment can be made before the mandate id exists, and binding is equally strong |
| D-6 | Expiry and status checked by the contract, not the circuit | Public anyway, simpler circuit, enforceable without a proof |
| D-7 | Hash-locked reference sha256(c + k) | A public reference can be copied. The secret behind this one cannot |
| D-8 | Reference uniqueness enforced on chain | Also gives the agent idempotent retries |
| D-9 | Agent refuses above its ceiling, no interactive confirm | Agents run unattended |
| D-10 | Recovery delay minimum 10 minutes on testnet | Long enough to cancel, short enough to try |
| D-11 | Both key contributions come from the builder, and the docs say so | These are testnet keys. Anyone can add a contribution |
| D-12 | The rules and the commitment are made where the prover runs: in the browser, or with `zkpay` on a computer | The rules never leave the owner. Both use the same Rust code, built once for each |
| D-13 | One script starts everything | Fewer moving parts |
| D-14 | Merchant store as JSON file with atomic rename | No extra dependency |
| D-15 | A payment must be the exact price | A payment can only match the item it was made for |
