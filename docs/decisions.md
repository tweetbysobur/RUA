# Decision log

The choices that shaped RUA, what else was considered, and why.

| ID | Decision | Alternatives rejected | Reason |
| --- | --- | --- | --- |
| D-1 | Mandates, receipts and alerts first. No delegation | Smaller fixes, a wider roadmap | Keeps one clear authority model |
| D-2 | A new deployment for each version of the contracts | Upgrade in place | Nobody, not even the owner, can change the code behind a wallet |
| D-3 | Sequential mandate ids | Hash ids | Collision-free and cheaper |
| D-4 | Mandates instead of one agent and a daily cap for the whole wallet | Keep both models | One authority model. A short mandate window covers a time-boxed budget. |
| D-5 | Context (network, wallet, mandate) as a public input, not inside the commitment | Commitment includes wallet | Commitment can be made before the mandate id exists, and binding is equally strong |
| D-6 | Expiry and status checked by the contract, not the circuit | Prove expiry against ledger time | Public anyway, simpler circuit, enforceable without a proof |
| D-7 | Hash-locked reference sha256(c + k) | Plain reference, agent signature over challenge | Plain is copyable. Signatures need key-type handling for contract accounts |
| D-8 | Reference uniqueness enforced on chain | Merchant only | Also gives the agent idempotent retries |
| D-9 | Agent refuses above its ceiling, no interactive confirm | Prompt the owner | Agents run unattended |
| D-10 | Recovery delay minimum 10 minutes on testnet | Days | Demo and tests must finish. Production would use days |
| D-11 | Both key contributions come from the builder, and the docs say so | Independent contributors | These are testnet keys. Anyone can add a contribution |
| D-12 | Mandate creation: zkpay CLI makes the policy and commitment, dashboard creates the mandate | In-browser Poseidon | Keeps policy on the owner's disk and avoids a second Poseidon implementation. |
| D-13 | One script, no Docker | Docker | Fewer moving parts |
| D-14 | Merchant store as JSON file with atomic rename | SQLite | No new dependency, enough for a demo merchant |
| D-15 | Payment exact amount, not "at least" | At least the price | A payment can only match the item it was made for |
