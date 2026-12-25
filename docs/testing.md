# Testing

Contract tests use real Groth16 proofs. Nothing in the payment authorization path is mocked.

## Suites

| Suite | Command | Tests |
| --- | --- | --- |
| Circuit and key ceremony | `cargo test --release --locked --manifest-path zk/Cargo.toml` | 16 |
| Wallet and verifier contracts | `cargo test --release --locked --manifest-path contracts/Cargo.toml` | 21 |
| Agent, prover, merchant, receipts | `(cd agent && npm ci && npm test)` | 49 |
| Dashboard rules and alerts | `(cd web && npm ci && npm test)` | 19 |
| Start script guards | `scripts/test-start.sh` | 16 |

That is 121 tests. CI runs all of them on every push, plus formatting, lints, builds and a check of the [proving keys](../keys/README.md) against the public Powers of Tau. The start script guards run on Linux and on macOS.

## On testnet

Current wallet `CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS`, verifier `CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO`, deployed on 24 December 2026. Transaction links are in the [main README](../README.md#on-testnet).

- `scripts/start.sh --fresh`: two payments land, four refusals send nothing
- `scripts/start.sh --ai`: an AI model buys two items and is refused the third
- `web/scripts/owner.mjs`: pause, resume, create a mandate, revoke it and withdraw from the dashboard, signed with the owner's key and confirmed by the ledger. A stand-in replaces the wallet extension

**The same code in testnet USDC**, workflow `testnet acceptance` with its asset set to USDC, [run 51746338838](https://github.com/tweetbysobur/RUA/actions/runs/51746338838), 25 December 2026: 32 of 32 checks passed. On a clean Linux machine with the tools installed, building, deploying and the demo took 274 seconds.

The two runs below used an earlier deployment of the same contract code, wallet `CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW`.

**Acceptance run**, workflow `testnet acceptance`, [run 51142385841](https://github.com/tweetbysobur/RUA/actions/runs/51142385841), 22 December 2026, commit 4858488: 32 of 32 checks passed with real transactions.

- Payments up to a mandate's budget, then refused
- Expiry of a short window, and a mandate that has not started
- Wallet pause and resume. Mandate pause, resume, revoke and complete
- Policy replacement voids proofs made under the old policy
- Owner change, accepted by the new owner
- Recovery: start, cancel, delay, finish
- The fee cap refuses before signing
- A copied transaction hash, and a second presenter without the secret, are refused by the merchant

**Read-only check of the live contracts**, workflow `verify live deployment`, [run 51147653658](https://github.com/tweetbysobur/RUA/actions/runs/51147653658), 22 December 2026: 56 of 56 passed. It read the ledger and simulated calls, so it sent nothing.

- On-chain code matches a build from source, byte for byte, and the verifier holds the key in `keys/vk.json`
- Payment events, token transfers and running totals agree
- Proofs with a changed merchant, amount, mandate, spent total or counter are rejected, and so are replays
- The agent cannot withdraw, revoke a mandate, propose an owner or start recovery
- Receipts check out against trusted code, network, ledger, amount and reference

## Interface

```bash
cd web
npm ci && npm run build
npm install --no-save playwright@1.66.1 axe-core@4.14.1
npx vite preview --port 4173 --strictPort &
W=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS
node scripts/smoke.mjs http://localhost:4173/ $W dashboard
node scripts/qa.mjs http://localhost:4173/ $W
```

Add `pages`, `use`, `motion`, `owner` or `failures` to the last command to run one part.

`qa.mjs` runs 247 checks in Chromium against the testnet wallet:

- Colour contrast of every token pair, and of the text over the hero artwork
- White words on every gold surface, on 12 screens and under the pointer
- axe accessibility rules and sideways scroll on 12 screens at 1280, 820 and 375px, and sideways scroll when a small phone turns
- Skip link, sidebar, tooltips, tabs, dialog, phone drawer and focus
- Landing page motion that waits until you can see it, plays once and comes to rest
- The way through the gate, Back to the same place, and Forward
- Screen transitions, and none with reduced motion
- Owner actions up to the signature. A stand-in wallet declines each one, so nothing is sent
- A failed download, also behind the gate, an unreadable wallet and a testnet that never answers

## Test index

The requirements in [prd.md](prd.md) point to these IDs. Z tests are in `zk/src/`, C tests in `contracts/wallet/src/test.rs`.

| ID | What it shows | Test |
| --- | --- | --- |
| Z-01 | A payment inside the mandate is allowed | `allows_payment_inside_mandate` |
| Z-02 | Over the per-payment limit | `rejects_over_payment_limit` |
| Z-03 | Over the budget | `rejects_over_budget` |
| Z-04 | Unknown merchant, or a zero id against an empty slot | `rejects_unknown_merchant`, `rejects_zero_merchant_against_empty_slot` |
| Z-05 | A proof is bound to every public input | `groth16_round_trip_binds_every_input`, `rejects_wrong_commitment` |
| Z-06 | Amounts stay above zero and inside 64 bits | `rejects_zero_amount`, `integers_must_fit_64_bits` |
| Z-07 | Keys from two contributions prove and verify, tampering is caught | `keys_from_ptau_prove_and_verify_after_two_contributions`, `tampered_l_query_is_caught` |
| C-01 to C-04 | Approved merchants are paid, limit and budget hold | `mandate_pays_approved_merchants_inside_its_limits`, `limit_and_budget_hold`, `proof_is_bound_to_merchant_and_amount` |
| C-05 to C-08 | Paused, revoked, completed, early or expired mandates cannot pay | `paused_wallet_and_inactive_mandates_cannot_pay`, `mandate_window_is_enforced` |
| C-09 | A proof for one wallet fails on another | `proof_for_one_wallet_fails_on_another` |
| C-10 | A proof for one mandate fails on another | `proof_for_one_mandate_fails_on_another` |
| C-11, C-25 | Replays and racing payments | `proofs_are_single_use_and_racing_payments_cannot_both_land` |
| C-12 | A new policy voids old proofs | `new_policy_voids_old_proofs` |
| C-13 to C-16 | Status changes follow the rules | `mandate_transitions_follow_the_rules` |
| C-17 | The paid event carries the reference | `paid_event_carries_reference_and_commitment` |
| C-18 | A reused reference is refused before money moves | `reused_reference_is_refused_before_money_moves` |
| C-19 to C-24 | Owner change and recovery | `owner_change_needs_both_owners`, `recovery_waits_for_the_delay_and_the_owner_can_cancel`, `the_agent_cannot_perform_owner_or_recovery_actions` |
| C-26 | Contract and prover compute the same ids | `merchant_id_and_context_match_prover` |
| M-01 to M-05 | Copied hash, expired or changed terms, second presenter, payer retry, look-alike contract | `agent/test/merchant.test.ts` |
| R-01 to R-05 | A genuine receipt passes. Tampering, another network or untrusted code fails | `agent/test/receipt.test.ts` |
| A-01 to A-06 | Unlisted site or address, over the ceiling, other token, other resource | `agent/test/agent-policy.test.ts`, `agent/test/payment.test.ts` |
| A-07 | An unconfirmed payment is never paid twice | `agent/test/receipt.test.ts` |
| P-01 to P-06 | Token scope, rate limit, lockout, plain refusals, admin events | `agent/test/prover.test.ts` |
| AI-01 to AI-06 | The AI agent buys, hears a refusal and still answers. It never pays twice for an item or retries a refusal, and an unknown payment ends the run | `agent/test/ai.test.ts` |
| D-01 to D-04 | Bursts, refusals, first merchant and recovery raise alerts. Alerts never act | `web/test/alerts.test.ts` |
| S-01 to S-05 | `start.sh` refuses anything but testnet, reuses a deployment, cleans up, and names a tool that is missing or too old | `scripts/test-start.sh` |
