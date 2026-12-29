# Product requirements

Who RUA is for, what they do with it, and the requirements the code meets. Each requirement names the test that shows it.

## People

- Owner: funds the wallet, issues mandates to agents, watches activity, stops things fast. Holds the owner key in a browser wallet and runs the prover, in the browser or on a computer.
- Agent operator: runs an AI agent that buys data or services. Holds the agent key and a prover token. Should never see the owner's private policy.
- Merchant: sells an API over x402. Wants to be paid before serving and to serve only the payer.
- Verifier (auditor, counterparty, anyone): wants to check a payment from public data alone.

## Use cases

- UC1: The owner creates a mandate "Research task, 3 data shops, 1 XLM per call, 20 XLM total, ends Friday" for agent A.
- UC2: Agent A buys a dataset. The payment passes only if the shop is on the mandate list, the price is within the per-payment limit and the mandate budget is not used up.
- UC3: The merchant serves the dataset only to the agent that paid, and returns a receipt.
- UC4: The owner sees a burst of payments, gets an alert and pauses the mandate from the dashboard.
- UC5: The owner revokes a mandate when the task ends, or it expires on its own.
- UC6: The owner rotates the owner key, or recovers after losing it, through a delay that the old owner can cancel.
- UC7: A new person signs in on the website, sets rules, starts an agent in the browser and lets an AI model shop, with nothing to install but a browser wallet.
- UC8: Anyone clones the repo and runs one command to see the whole flow on testnet.

## What it must do

P0 is core, P1 supports it. Test IDs are listed in [testing.md](testing.md).

| ID | Requirement | Priority | Acceptance |
| --- | --- | --- | --- |
| FR-1 | Owner creates a mandate with agent, policy commitment, valid_from and valid_until | P0 | create_mandate returns a new id and emits mandate_created. Test C-01 |
| FR-2 | Mandate pays only when Active, inside its window, wallet not paused | P0 | Tests C-05 to C-08 |
| FR-3 | Payment must satisfy merchant list, per-payment limit and remaining budget, proven in ZK against contract-held spent | P0 | Tests Z-01 to Z-06, C-02 to C-04 |
| FR-4 | Each proof is good for one payment on one mandate of one wallet on one network | P0 | Tests C-09 to C-12 |
| FR-5 | Owner can pause, resume, revoke, complete, change window and replace policy of a mandate | P0 | Tests C-13 to C-16 |
| FR-6 | Every payment carries a reference from a merchant challenge. The contract refuses a reused reference | P0 | Tests C-17, C-18 |
| FR-7 | Merchant serves only a presenter who knows the hash-lock secret behind the reference | P0 | Tests M-01 to M-04 |
| FR-8 | Merchant accepts only wallets with a trusted code hash and trusted verifier | P0 | Test M-05 |
| FR-9 | Canonical receipt and a verify function usable by agent, merchant and dashboard | P0 | Tests R-01 to R-05 |
| FR-10 | Agent pays only allowlisted origins, allowlisted payTo addresses and amounts under a ceiling | P0 | Tests A-01 to A-06 |
| FR-11 | Agent retries without double paying when a submission result is uncertain | P1 | Test A-07 |
| FR-12 | Prover issues per-agent tokens scoped to mandates, with rate limits, refusal budgets and lockout | P0 | Tests P-01 to P-06 |
| FR-13 | Owner rotation (two-step) and recovery with a cancellable delay | P1 | Tests C-19 to C-24 |
| FR-14 | Dashboard: overview, agents, mandates, payments, receipts, spending, alerts, security | P0 | [Interface checks](testing.md#interface) |
| FR-15 | Risk alerts from public events, plus owner-only prover alerts on localhost | P1 | Tests D-01 to D-04 |
| FR-16 | scripts/start.sh runs the full testnet demo in one command and refuses non-testnet | P0 | Tests S-01 to S-05 |
| FR-17 | README and docs state the limits, including who made the keys | P0 | [Good to know](../README.md#good-to-know) |
| FR-18 | The browser can write the rules, run the agent and make the proofs. The rules never leave it | P1 | `web/scripts/agent.mjs`, `web/test/` |
| FR-19 | A new person can learn the dashboard from a tour and a guide | P1 | `web/scripts/tour.mjs` |

## How well it must do it

- NFR-1 Fail closed: any missing, stale or unverifiable state means no payment.
- NFR-2 Exact integers: amounts in the token's smallest unit (7 decimals for XLM and USDC). i128 on chain, u64 in the circuit, bigint in TypeScript, decimal strings in JSON. No floating point in any money path. The dashboard formats with bigint only.
- NFR-3 Privacy: merchant list, per-payment limit, budget and task label never leave the owner's machine or browser except as a Poseidon commitment.
- NFR-4 Proving time under 2 seconds. Measured at about 0.3 seconds on 4 cores.
- NFR-5 pay must stay within Soroban resource limits. On testnet a payment costs 0.0026 to 0.0033 XLM.
- NFR-6 Testnet only. Every script and service refuses another network passphrase.
- NFR-7 No secrets in logs, URLs, command output or the repo.

## Out of scope

Delegation and parent or child mandates, multi-chain, escrow and disputes, agent reputation, autonomous policy changes, marketplace, mainnet custody, independent ceremony contributors.
