# Testing

Contract tests use real Groth16 proofs. Nothing in the payment authorization path is mocked.

## Suites

| Suite | Command | Tests |
| --- | --- | --- |
| Circuit and key ceremony | `cargo test --release --locked --manifest-path zk/Cargo.toml` | 16 |
| Wallet and verifier contracts | `cargo test --release --locked --manifest-path contracts/Cargo.toml` | 21 |
| Agent, prover, merchant, receipts | `(cd agent && npm ci && npm test)` | 62 |
| Dashboard rules, alerts and docs pages | `(cd web && npm ci && npm test)` | 37 |
| Start script guards | `scripts/test-start.sh` | 16 |

That is 152 tests. CI runs all of them on every push, plus formatting, lints, builds and a check of the [proving keys](../keys/README.md) against the public Powers of Tau. The start script guards run on Linux and on macOS.

## On testnet

### The live wallet, 24 December 2026

The website opens this wallet. The [main README](../README.md#real-payments-you-can-check) links each of its payments and owner actions.

| What | Value |
| --- | --- |
| Wallet | `CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS` |
| Verifier | `CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO` |
| Wallet code, wasm hash | `0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb` |
| Verifier code, wasm hash | `8ba5c89c9602f5aac8eeb1b247d68723cabd2c295ec9f24afab17766a8c20e5f` |
| Mandate 1, commitment | `260efb63475f24f34f773e30e7f081d39968e266dd08360a4ef541612c6d52d6` |
| Mandate 1, end | 22 February 2027 |

- `scripts/start.sh --fresh`: two payments land, four refusals send nothing
- `scripts/start.sh --ai`: an AI model buys two items and is refused the third
- `web/scripts/agent.mjs`, 29 December 2026: a new account creates a wallet, sets rules, starts an agent in the browser, buys two items and is refused when it breaks a rule. A second mandate takes 7.25 and 123.4567891 XLM as its rules, pays 6 XLM and stops when the wallet runs low. 29 of 29 checks passed. With `--ai`, an AI model then buys two items by itself, is refused the third and answers a follow-up without buying again: 32 of 32
- The real Albedo wallet, 29 December 2026: a new account signs in, creates a wallet and adds 10 XLM. With its window blocked or closed the page says so, and the next try goes through
- `web/scripts/signin.mjs`, 27 December 2026: a new account signs in, creates a wallet, adds money, withdraws, signs out and finds the same wallet on another device. 24 of 24 checks passed. A stand-in that signs replaces the wallet extension, here and in `agent.mjs`
- `web/scripts/security.mjs --wait`, 29 December 2026: the owner proposes a new owner, who accepts. A recovery is set, started, cancelled, started again and finished after its ten minutes. Alerts show each step. Every change is signed and confirmed by the ledger
- `web/scripts/owner.mjs`: pause, resume, create a mandate, revoke it and withdraw from the dashboard, signed with the owner's key and confirmed by the ledger. A stand-in replaces the wallet extension

### The same code in testnet USDC, 25 December 2026

Workflow `testnet acceptance` with its asset set to USDC, [run 51746338838](https://github.com/tweetbysobur/RUA/actions/runs/51746338838): 32 of 32 checks passed. It ran the demo and the whole mandate lifecycle. On a clean Linux machine with the tools installed, building, deploying and the demo took 274 seconds.

| What | On the ledger |
| --- | --- |
| Wallet | [`CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP`](https://stellar.expert/explorer/testnet/contract/CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP) |
| Asset contract | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Payment #0, 0.1 USDC | [`80c1310d...eb06c964`](https://stellar.expert/explorer/testnet/tx/80c1310d20c5e157f4bb4ceb20b810f10edbba3e48f051035b5e98e7eb06c964) |
| Payment #1, 0.2 USDC | [`2f1c04d8...895bb1a4`](https://stellar.expert/explorer/testnet/tx/2f1c04d823f9e46926e71598ffcf882de19f8f6984a4798b9aa6db59895bb1a4) |

[Open this wallet in the dashboard](https://rua.abdulsobur.xyz/?wallet=CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP#/). Its keys were not kept, so it is a record to read and verify.

### The full mandate lifecycle, 22 December 2026

Workflow `testnet acceptance`, [run 51142385841](https://github.com/tweetbysobur/RUA/actions/runs/51142385841), commit 4858488, with the same contract code: 32 of 32 checks passed over 30 transactions.

- Payments up to a mandate's budget, then refused
- Expiry of a short window, and a mandate that has not started
- Wallet pause and resume. Mandate pause, resume, revoke and complete
- Policy replacement voids proofs made under the old policy
- Owner change, accepted by the new owner
- Recovery: start, cancel, delay, finish
- The fee cap refuses before signing
- A copied transaction hash, and a second presenter without the secret, are refused by the merchant

| What | On the ledger |
| --- | --- |
| Wallet | [`CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW`](https://stellar.expert/explorer/testnet/contract/CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW) |
| Verifier | [`CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA`](https://stellar.expert/explorer/testnet/contract/CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA) |
| Payment #0, 0.1 XLM | [`f9a8d3f2...ece47645`](https://stellar.expert/explorer/testnet/tx/f9a8d3f2d996e86cdf052ec36523e27de6d4defa6a9bde729663686cece47645) |
| Payment #1, 0.2 XLM | [`f39e4fa0...db61a084`](https://stellar.expert/explorer/testnet/tx/f39e4fa0894a17f0a3ba86e77e99b735ace817c5c271efb6843da1a0db61a084) |
| A mandate reaches its 0.3 XLM budget. The next payment cannot be proven | [`8be8618f...797841bb`](https://stellar.expert/explorer/testnet/tx/8be8618fa2ce9a720ad667f33fced3c3ab00a8f9a20ae104107da1f9797841bb) |
| Owner pauses the wallet. Payments are refused until it resumes | [`45ff1bbe...c76acaca`](https://stellar.expert/explorer/testnet/tx/45ff1bbec64b770dee8c9081106ea39cfe3aecc7e970669d22e9998ec76acaca) |
| Owner revokes a mandate. Payments under it are refused | [`6db4e1f5...537eadbc`](https://stellar.expert/explorer/testnet/tx/6db4e1f589c2167e405e017805342a7e3a655054bc33292b3267bf35537eadbc) |
| Payment inside a 90 second window. Later ones are refused | [`e80f97c1...2ab917f6`](https://stellar.expert/explorer/testnet/tx/e80f97c1f312e9b7c2e79a3e624357d458a07bb493bfa483da9343f72ab917f6) |
| Owner replaces the rules. Proofs under the old ones are rejected | [`3b400344...9938f0d7`](https://stellar.expert/explorer/testnet/tx/3b4003447a1d802bc773a91fa45f47ca37c3869de1acd15ee36e692c9938f0d7) |
| Payment the shop serves only to its payer | [`3f2516d1...e17f3440`](https://stellar.expert/explorer/testnet/tx/3f2516d1d53daad43d0507a10fffe88e1670bb46c8533bee22a1a26be17f3440) |
| Recovery finishes only after its 10 minute delay | [`9e4e39f9...de694fb8`](https://stellar.expert/explorer/testnet/tx/9e4e39f990abf2a075fb304ace5e04813d0c6b4b108d1504fb24ded1de694fb8) |

The keys of this wallet were not kept, so it is a record to read and verify.

### Read-only check of the live contracts, 22 December 2026

Workflow `verify live deployment`, [run 51147653658](https://github.com/tweetbysobur/RUA/actions/runs/51147653658), on the lifecycle wallet above: 56 of 56 passed. It read the ledger and simulated calls, so it sent nothing.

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

`node scripts/agent.mjs http://localhost:4173/` runs the browser agent with real testnet transactions: a new wallet, rules, two purchases, refusals over the limit and over the total, and a paused mandate. It also reads every request the page sends, and fails if the rules or the agent's key are in one.

`node scripts/tour.mjs http://localhost:4173/` walks the tour on a desktop and a phone and reads the guide. It sends nothing.

Add `pages`, `use`, `motion`, `owner` or `failures` to the last command to run one part.

`qa.mjs` runs 300 checks in Chromium against the testnet wallet:

- Colour contrast of every token pair, and of the text over the hero artwork
- White words on every gold surface, on 13 screens and under the pointer
- axe accessibility rules and sideways scroll on 13 screens at 1280, 820 and 375px, and sideways scroll when a small phone turns
- Skip link, sidebar, tooltips, tabs, dialog, phone drawer and focus
- Landing page motion that waits until you can see it, plays once and comes to rest
- The way through the gate, Back to the same place, and Forward
- Screen transitions, and none with reduced motion
- Owner actions up to the signature. A stand-in wallet declines each one, so nothing is sent
- Requests to testnet that get lost: asked again, and a review that offers **Try again**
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
