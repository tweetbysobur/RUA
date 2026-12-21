RUA PHASE 0 AUDIT REPORT

Repository: github.com/tweetbysobur/rua (private), branch main, commit 615f15a
Date: 20 December 2026
Scope: whole repository, read-only. No source edits, commits, deploys or transactions.

This is an internal code review against the Phase 0 brief. It is not an independent third-party security audit, and it does not replace one.

The brief's seven reviewer roles (repository, ZK, contracts, backend/x402, frontend, testing/CI, security) were combined into one reviewer, as the brief allows. Every finding below was traced in source, tests or command output. Inferences and unverified points are labelled.


## 1. Executive summary

What RUA is today: a working testnet product, built by one maintainer between 19 and 20 December 2026. An agent pays x402 merchants from a Soroban wallet. Every payment carries a Groth16 proof that it fits a private owner policy (approved merchants, per-payment cap, daily cap). The wallet checks the proof on chain before moving funds.

Strongest parts
- The on-chain enforcement core is sound as traced. The wallet builds every public input from its own state, so the agent cannot choose them. A payment counter makes each proof single-use. Verification, accounting and transfer happen in one call, in a safe order.
- Real proofs are used in every contract test. There are no mocks in the proof path. 35 tests pass (13 circuit and ceremony, 15 contract, 7 agent).
- Keys are derived from the public Hermez Powers of Tau, and CI re-checks the ceremony on every push.
- Layered authority. Spending needs both the agent's signing key and a proof from the owner's prover. Either one alone cannot move funds.
- A testnet run on 20 December produced 2 proof-checked payments and 2 refusals with no transaction.

Biggest risks
- H-1: The merchant accepts any confirmed transaction hash as payment, without proof that the presenter made it. Anyone watching the ledger can race the paying agent and take the resource it paid for.
- M-1: Both phase-2 key contributions came from environments run by the builder. The README line "No single person made the proving keys" overstates this. Whoever knows the phase-2 secret could forge proofs for this circuit.
- M-2: Any URL can make the agent spend its budget by returning a 402 that names an approved merchant as payTo.
- M-3: The prover can be probed. An agent holding the token can learn the caps and test merchant membership, so "the agent learns nothing about the policy" is not fully true.
- Delivery: the README run path needs Rust, the wasm target and a source build of stellar-cli, and uses two commands. Judges asked for one start command.

Readiness
- Hackathon testnet demo: ready, after the owner's own steps (make the repo public, submit).
- Phase 1 (requirements and architecture): ready to start. No CRITICAL findings and no blockers. Decisions in section 17 are needed first.
- Mainnet with real funds: not ready. It needs an independent audit, an independent ceremony, owner recovery, and the H-1 fix.


## 2. Repository inventory

State at start and end of the review
- Root a fresh clone of origin, branch main, HEAD 615f15a, working tree clean before and after.
- 17 commits, earliest 19 Dec 2026 15:43 UTC, all after the 14 Dec eligibility date. All authored "Buhari Sobur". No co-author lines. No AI tool names in files or commit messages (grep: 0).

Top level
| Path | Language and tooling | Lines | Purpose |
| --- | --- | --- | --- |
| zk/ | Rust 2021, arkworks 0.6, clap | 1,250 | Spend circuit, policy files, prover CLI (zkpay), phase-2 ceremony |
| keys/ | binary and JSON | 3 files | spend.pk (1.27 MB), vk.json, ceremony.json |
| contracts/verifier | Rust, soroban-sdk 30.1.0 | 102 | Groth16 BN254 verifier, VK fixed at deploy |
| contracts/wallet | Rust, soroban-sdk 30.1.0 | 302 + 304 tests | RUA wallet |
| agent/ | TypeScript, Node 22.12+, @stellar/stellar-sdk 17.5, tsx | 650 | Agent CLI, owner's prover server, demo merchant, x402 helpers |
| web/ | TypeScript, Vite 8, Stellar Wallets Kit 2.8 | 330 | Owner dashboard (single page) |
| scripts/ | bash | 150 | deploy.sh (testnet), demo.sh (agent run) |
| .github/workflows | GitHub Actions | 4 files | ci, ceremony, testnet demo, dashboard smoke |
| README.md, LICENSE | | | Docs, Apache 2.0 |

Lockfiles: zk/Cargo.lock, contracts/Cargo.lock, agent/package-lock.json, web/package-lock.json.

Entry points
| Command | What starts | Reads |
| --- | --- | --- |
| scripts/deploy.sh | Testnet identities, contract build, verifier and wallet deploy, 50 XLM funding | keys/vk.json, writes policy.json, agent/.env, agent/owner.env, deployments/testnet.local.json |
| scripts/demo.sh | Prover :4030, shop :4021, stranger :4022, four agent runs | both env files |
| npm run prover (agent/) | Owner's policy prover, 127.0.0.1:4030 | agent/owner.env, policy.json, keys/spend.pk, zkpay binary |
| npm run merchant | Demo merchant | agent/.env |
| npm run agent -- fetch URL / status | Agent CLI | agent/.env |
| zkpay new-policy / commitment / merchant-id / prove / ceremony init, contribute, verify | Rust CLI | policy.json, keys/ |
| web: npm run dev | Dashboard | VITE_RPC_URL, ?wallet= |

External dependencies: Stellar testnet RPC (soroban-testnet.stellar.org), friendbot (via stellar keys fund), the native XLM Stellar Asset Contract, stellar.expert links, circom.info ptau download (CI only), browser wallets through Stellar Wallets Kit.

Ignored and secret files: target/, node_modules/, dist/, .env*, owner.env, policy*.json, .stellar/. Nothing secret is tracked (checked with git ls-files). Testnet secret keys live in plaintext in agent/.env and the stellar CLI keystore on the machine that runs deploy.sh.

Dead or leftover code
- zk/src/lib.rs:221 `setup()` (single-party key generation) is still public, used only by tests. Low risk, but it can be mistaken for a production path.
- zk/src/ceremony.rs:388 `let _ = prev_g2;` is dead.
- examples/policy.example.json is allowed in .gitignore but does not exist.


## 3. Verified architecture

```mermaid
flowchart LR
  subgraph AgentHost[Agent host]
    A[agent CLI<br/>agent.ts]
  end
  subgraph OwnerHost[Owner host]
    P[policy prover<br/>prover-server.ts :4030]
    Z[zkpay prove<br/>Rust]
    PF[(policy.json<br/>spend.pk)]
    D[dashboard<br/>web/]
  end
  subgraph Merchant
    M[merchant API<br/>merchant.ts]
  end
  subgraph Stellar[Stellar testnet]
    W[RUA wallet contract]
    V[verifier contract]
    T[native XLM SAC]
    R[(RPC)]
  end
  A -- GET / 402 x402 v2 --> M
  A -- POST /prove, bearer token --> P
  P --> Z --> PF
  P -- status read --> R
  A -- pay, signed by agent key --> W
  W -- verify --> V
  W -- transfer --> T
  A -- GET + PAYMENT-SIGNATURE --> M
  M -- getTransaction --> R
  D -- status, events --> R
  D -- set_paused, withdraw, signed by owner wallet --> W
```

Trust boundaries
1. Agent host: holds the agent secret key and the prover token. Untrusted for policy contents.
2. Owner host: holds policy.json and the proving key. In the demo it is the same machine and the same repo folder as the agent. The separation is logical (different env files and processes), not physical.
3. Merchant: untrusted by the agent. Trusts its own RPC.
4. Chain: the security boundary. The contracts decide.

Deployment topology: everything runs locally against public testnet. Contracts are deployed per run by scripts/deploy.sh. No hosted service exists.

Architecture write-up: matched the code at 615f15a on every point checked in this review.


## 4. End-to-end payment trace

| # | Step | Code | State change | Failure mode | Tests |
| --- | --- | --- | --- | --- | --- |
| 1 | Merchant answers 402 with PAYMENT-REQUIRED (x402Version 2, scheme rua-zk, network stellar:testnet, asset = SAC, amount in stroops, payTo, maxTimeoutSeconds 600) | agent/src/merchant.ts handle(), L80-99 | none | | none for merchant |
| 2 | Agent decodes header, picks the entry matching scheme, network and its own TOKEN_ID, validates fields | agent/src/agent.ts:34-41, payment.ts selectRequirements L85, checkRequirements L74 | none | Throws on wrong version, scheme, network, asset, bad amount | payment.test.ts (7) |
| 3 | Agent asks prover for a proof (merchant, amount) with bearer token | prover-client.ts requestProof | none | 403 refusal, 401, 429, 409 paused, 500 | none |
| 4 | Prover checks token (timing-safe), rate limit 20/min, input shape, then reads wallet status from RPC | prover-server.ts:37-78 | none | Paused gives 409 | none |
| 5 | zkpay checks policy in plain code, builds public inputs (commitment, merchant id, amount, spent_today, nonce), proves, verifies locally | zk/src/lib.rs prove() L226-244, main.rs L236 | none | PolicyRefusal before proving | lib.rs tests |
| 6 | Circuit: Poseidon(policy) = commitment, merchant ≠ 0 and in list, 0 < amount ≤ cap, spent + amount ≤ daily cap, nonce < 2^64 | zk/src/lib.rs:165-215 | none | Unsatisfiable, no proof | lib.rs tests |
| 7 | Agent submits wallet.pay(merchant, amount, proof), signed by agent key | agent/src/wallet.ts pay L53-65 | | Throws if not SUCCESS | none |
| 8 | Wallet: agent.require_auth, paused check, amount bounds, builds public inputs from own state, calls verifier | contracts/wallet/src/lib.rs:139-167 | none yet | Paused #1, BadAmount #2, ProofRejected #3 | 15 contract tests |
| 9 | Verifier: input count, each input < r, vk_x, 4-pair pairing check | contracts/verifier/src/lib.rs:65-97 | TTL bump | false | verifier_rejects_bad_inputs |
| 10 | Wallet writes Day, Spent, Nonce+1, then transfers, then emits paid{merchant, amount, spent_today, day, nonce} | lib.rs:169-179 | Day, Spent, Nonce | Transfer failure reverts all | pays_approved..., daily_cap... |
| 11 | Agent retries once on #3 (stale proof), then resends GET with PAYMENT-SIGNATURE {accepted, payload.transaction = hash} | agent.ts:51-78 | none | | none |
| 12 | Merchant: sameTerms, hash not yet redeemed, getTransaction SUCCESS, age ≤ 600 s, SAC transfer to payTo ≥ price, a paid event from the sender contract with topic payTo. Marks hash redeemed, serves, returns PAYMENT-RESPONSE | merchant.ts:105-126, payment.ts verifyPayment L114-134 | in-memory redeemed set | 402 with reason | none |

Specific questions from the brief
- Proof replay: blocked. The nonce public input increments on every payment (lib.rs:173), so a proof works once. Tests: proof_cannot_be_replayed_on_a_later_day, proof_held_back_for_a_later_slot_is_rejected.
- State change between proof and execution: the wallet rebuilds inputs from current state, so any change (another payment, new day with spending, new policy) makes the proof fail with #3 before money moves. Fails closed.
- Concurrent requests exceeding a limit: not possible on chain. Two proofs for the same nonce cannot both land. The prover also serializes requests (prover-server.ts:76-93).
- Mismatch found: step 12 binds payment to a hash, not to the payer. See H-1.


## 5. Feature verification matrix

| Capability | Claimed in README | Present | Tested | Verified on testnet | Status |
| --- | --- | --- | --- | --- | --- |
| Private policy, commitment on chain | yes | yes | yes | yes | Verified |
| Approved-merchant check | yes | yes | yes | yes (stranger refused) | Verified |
| Per-payment cap | yes | yes | yes | yes (6 XLM refused) | Verified |
| Daily cap, UTC day reset | yes | yes | yes | partial (not crossed on testnet) | Verified in tests |
| Single-use proofs (nonce) | yes | yes | yes | yes | Verified |
| Pause | yes | yes | yes | dashboard path not exercised on testnet | Partial |
| Withdraw | yes | yes | auth only | not exercised | Partial |
| set_agent (revoke agent) | yes | yes | no | no | Present, untested |
| set_policy | yes | yes | yes | no | Present, no tooling to drive it |
| Owner's prover keeps policy from agent | yes | yes | no | yes (refusal reasons only in prover log) | Partial, see M-3 |
| Keys from public ptau plus phase 2 | yes | yes | yes | CI ceremony-check | Verified, see M-1 |
| x402 v2 message shapes | yes | yes | yes (7) | yes | Verified, custom scheme |
| Merchant on-ledger check | yes | yes | no | yes | Partial, see H-1 |
| Dashboard: balance, spend, count, history | yes | yes | smoke only | yes (49.7 XLM, 2 rows) | Verified |
| Dashboard: pause, withdraw | yes | yes | no | no | Unverified |
| Verifiable receipts | no | partial (paid event plus PAYMENT-RESPONSE) | no | | Missing |
| Task-bound mandates | no | no | | | Missing |
| Delegation | no | no | | | Missing |
| Risk monitoring | no | no | | | Missing |
| SDK, developer docs | no | no (agent/src is importable but not packaged) | | | Missing |


## 6. ZK and cryptography review

Confirmed correct as traced
- Commitment: Poseidon sponge (BN254, rate 2, capacity 1, alpha 5, 8 full and 57 partial rounds, arkworks Grain LFSR constants) over [DOMAIN_TAG "RUA1", 8 merchant ids, per cap, daily cap, salt]. Host (lib.rs:82-86) and circuit (lib.rs:187-196) absorb the same list in the same order.
- Salt: 248 random bits from OsRng (main.rs:216-217), so the commitment hides the policy.
- Merchant id: first 31 bytes of sha256(strkey) in both zkpay (lib.rs:54-59) and the contract (wallet lib.rs:259-264). Test merchant_id_matches_prover covers it.
- Membership: zero merchant excluded first, then product of differences = 0 (lib.rs:200-205). Empty slots are zero, so they never match. Duplicates are harmless.
- Ranges: FpVar enforce_cmp also enforces both sides ≤ (p-1)/2, so field wraparound is impossible for amount, spent + amount and the caps. The contract limits amount to u64 and spent comes from contract state. Nonce is bound below 2^64 (lib.rs:173).
- Public inputs are rebuilt by the wallet, and the verifier rejects any input ≥ r (verifier lib.rs:76-79).
- Proof generation fails closed: plain policy check first, then prove, then local verify (lib.rs:235-242).
- Point decoding in zkpay checks curve and subgroup (lib.rs:294-323).
- Ceremony verify (ceremony.rs:352-405): checks every non-delta key element equals the ptau-derived value, each contribution step by pairing, the final delta, and that L and H were divided by the final delta (random linear combination).

Findings
- M-1 (MEDIUM, confirmed): phase 2 has two contributions, "GitHub Actions run 50616272824" and "RUA build workspace" (keys/ceremony.json). Both ran in environments controlled from the builder's side. Groth16 soundness for this circuit depends on at least one contributor's secret being destroyed, and nobody outside can confirm that. README.md:49 says "No single person made the proving keys", which is accurate for phase 1 but overstates phase 2. Fix: reword now, and gather contributions from people outside the project before any real-money use.
- L-1 (LOW, confirmed): contributions carry no signature and no hash chain to the previous transcript, and there is no closing random beacon. Names in ceremony.json are self-reported. Soundness still holds under the pairing checks as traced, but the record cannot show who contributed.
- L-2 (LOW, confirmed): the phase-2 code is custom (not snarkjs), and its correctness rests on this project's own tests (4 ceremony tests, plus a real proof made from the ceremony keys). It has not been peer reviewed.
- I-1 (INFO): the proof is not bound to the wallet address, network, token or agent. Two wallets with the same commitment and same nonce and spent value would accept the same proof. Because the salt is random per policy, this only matters if an owner reuses one policy.json for two wallets. Fix in Phase 4: add a wallet id hash as a public input.
- I-2 (INFO): caps inside the circuit are bounded only by (p-1)/2, not 64 bits. zkpay always writes u64 caps, so this matters only for a hand-built commitment.
- I-3 (INFO): Poseidon constants are arkworks' own, not circomlib's. Other tooling cannot reproduce the commitment without the same parameters.
- I-4 (INFO, unverified here): the verifier relies on the Soroban BN254 host functions to reject proof points that are off the curve or out of the subgroup. Not traced into the host in this review.
- Groth16 malleability: not exploitable, because the nonce burns on use and only the agent can call pay.


## 7. Soroban contract review

Confirmed correct as traced
- Authority: pay needs the agent (lib.rs:140-141). set_policy, set_agent, set_paused, withdraw need the owner. The constructor sets all state once. There is no other admin.
- No payment without a valid proof: verify must return true before any write or transfer (lib.rs:164-167).
- Atomicity: state writes, transfer and event are one invocation. A failed transfer reverts the writes.
- Order: spend is recorded before the transfer (checks, effects, interaction). The SAC does not call back.
- Daily window: ledger timestamp / 86,400 (UTC). Spent resets when the day changes (lib.rs:277-287). Tested.
- Arithmetic: amount bounded to 1..2^64-1, spent ≤ daily cap, i128 math, overflow-checks on in release.
- Policy change voids old proofs (commitment is a public input). Tested.
- Pause blocks pay. Tested.
- Contracts are immutable (no upgrade entry point). The VK is fixed at verifier deploy.
- Wasm sizes: verifier 5,861 bytes, wallet 9,529 bytes (stellar contract build, this review).

Findings
- M-4 (MEDIUM, confirmed): no owner rotation or recovery. Owner is set once (lib.rs:126) and there is no set_owner. A lost owner key means no pause, no withdraw and no policy change, while the agent can keep spending inside the policy.
- L-3 (LOW, confirmed): set_agent, unpause and withdraw to another address have no tests. withdraw is tested only for authorization (test.rs:265-276).
- L-4 (LOW, confirmed): the instance TTL is extended only by state-changing calls (lib.rs:297-299). A wallet idle for about 500,000 ledgers (roughly a month) gets archived and needs a restore. The verifier extends its own TTL on every verify.
- I-5 (INFO): the paid event publishes merchant, amount, spent_today, day and nonce. Anyone can link all payments of a wallet and see daily totals. This matches the README ("what the chain sees").
- I-6 (INFO): no per-payment reference field. Receipts and merchant binding (H-1) need one.
- Resource cost of pay with the 4-pair pairing check: not measured in this review. The testnet transactions succeeded.


## 8. Backend, agent, x402 and merchant review

Prover (agent/src/prover-server.ts)
- Bearer token checked in constant time (L37-40). Binds 127.0.0.1 only (L98). Body capped at 4 KB. Input validated. Paused wallet refused. Requests serialized. Refusal reason kept in the owner's log (L84-88).
- M-3 (MEDIUM, confirmed by code reading): the prover is an oracle. A token holder can ask "would this merchant and amount pass?" and read 200 or 403. Binary search finds the per-payment cap in about 30 requests, and any candidate address can be tested for membership. The global limit is 20 per minute (L25). The file header (L5-6) says the agent "learns nothing about the merchants or caps", which overstates this. Fix: refusal budget per token, alert the owner on repeated refusals, reword the claim.
- L-5 (LOW, confirmed): 500 responses return internal error text (L97), including zkpay stderr. No policy data was found in those messages, but they are not needed by the agent.
- L-6 (LOW, confirmed): amount accepts up to 20 digits (L73), above u64. zkpay then fails to parse and the agent sees a 500 instead of a 400.
- L-7 (LOW): one shared token, no per-agent identity, no TLS if PROVER_URL is changed to a remote host, no persistent audit log.
- I-7 (INFO): refusal is detected by matching words in zkpay's stderr (proof.ts:48). Fragile if messages change.
- RPC trust: the prover reads spent and nonce from RPC. A lying RPC can only make proofs that fail on chain. Fail closed.

Agent (agent/src/agent.ts, wallet.ts)
- Signs only wallet.pay with its own key. Never holds the policy. Checks asset equals its own TOKEN_ID.
- M-2 (MEDIUM, confirmed by code reading): the agent pays whatever payTo and amount a 402 names, as long as the policy allows it. Any URL, including an unapproved site, can return payTo = an approved merchant and amount = the cap. Funds go to the approved merchant, not the attacker, but the daily budget drains with no service received. Fix: agent-side price ceiling per request, origin-to-payTo pinning, or owner confirmation above a threshold.
- L-8 (LOW, confirmed): if a transaction is submitted but confirmation times out, pay throws "payment did not confirm" (wallet.ts:61-63). The transaction may still land. A rerun asks for a new proof and can pay twice for one resource. No idempotency key per resource.
- Retry: exactly one retry, only on contract error #3 (agent.ts:66). Correct for stale proofs.

x402 compatibility
- Headers and message shapes match x402 v2 types (@x402/core 2.34.0) as checked on 20 December.
- I-8 (INFO): scheme rua-zk and network stellar:testnet are custom and hard-coded (payment.ts:12-14). Standard x402 clients and facilitators cannot pay or settle it.

Merchant (agent/src/merchant.ts, payment.ts verifyPayment)
- Checks: terms equal, hash unused, tx SUCCESS, age ≤ maxTimeoutSeconds, SAC transfer of at least the price to payTo, paid event from the sending contract with payTo topic.
- H-1 (HIGH, confirmed by code reading, not exploited): the PAYMENT-SIGNATURE carries only a transaction hash. Nothing proves the presenter made the payment. Transaction hashes are public once confirmed. An observer who sees a RUA payment to the merchant can send the hash first and receive the resource. The paying agent then gets "payment already used" (merchant.ts:113-119). No wallet funds are stolen, but a paid service can be taken. Fix: the merchant issues a one-time reference in the 402 (extra field), the wallet's pay takes a reference argument and emits it in the paid event, and the merchant matches it. Alternative: the agent signs the challenge with its key and the merchant checks it is the wallet's agent.
- L-9 (LOW, confirmed): the redeemed set lives in memory (merchant.ts:64). A restart within the 600 s window allows reuse of a hash.
- L-10 (LOW, confirmed): the paid-event check (payment.ts:131) accepts any contract that emits a "paid" event. A fake wallet that transfers and emits the event passes. The merchant still gets paid, but "went through a RUA policy check" is not proven. Fix: check the sender's wasm hash or a known verifier.
- I-9 (INFO): payment is not bound to the resource path. A larger payment for one product can be redeemed for a cheaper one with the same payTo. Merchant-side loss only.


## 9. Owner platform and developer experience

Dashboard (web/)
- One page: wallet lookup by contract ID, balance, spent today, payment count, state, agent, owner, commitment, recent payments, and owner controls (pause and withdraw) shown only when the connected wallet is the owner.
- All values come from live chain state through RPC. No mock or hard-coded data (rule 1 holds).
- Smoke test on 20 December against the live wallet: 49.7 XLM, 2 payment rows, no page errors.
- Safe DOM writes (textContent). innerHTML is used only with fixed strings (main.ts:85).
- Gaps (Build): no set_agent (revoke agent), no policy editor or set_policy, no mandate, budget or merchant management, no analytics or alerts, no multi-wallet view, no transaction hash shown after an owner action.
- L-11 (LOW): payment history covers only what RPC still keeps (main.ts:96-108). The page says "Recent payments" but not how far back.
- L-12 (LOW): network hard-coded to testnet (main.ts:7-8). No warning if the browser wallet is on another network.
- L-13 (LOW, confirmed): bundle 878 KB minified (web/dist), mostly the wallet kit.
- Accessibility, keyboard and phone-width behaviour: labels and a role=status message exist. Not measured with tools in this review.

Developer experience
- README has a "How to run" section, tests section and limits.
- M-5 (MEDIUM, delivery): the run path needs rustup, the wasm32v1-none target, a source build of stellar-cli (minutes to compile) and Node, then two commands (deploy.sh and demo.sh). The judging brief asks for one start command, and judges clone and run the code.
- No SDK package, no API reference for the prover, no examples folder.


## 10. Threat model

| Threat | Attacker can | Path | Existing control | Residual | Recommended |
| --- | --- | --- | --- | --- | --- |
| Agent key stolen | Sign pay | Needs a valid proof too | Proof requirement, pause, set_agent | None without the prover token | Keep both secrets apart in production |
| Agent key + prover token stolen | Spend up to the policy | Request proofs, call pay | Caps on chain, pause | Up to daily cap per day | Alerts on spend, refusal budget |
| Prover server compromised | Read policy, mint proofs | Cannot submit without agent key | Layered keys | Privacy loss | Separate host, encrypted policy at rest |
| Malicious merchant (approved) | Overcharge up to cap per request | 402 with cap price | Per-payment cap | Budget drain | Agent price ceiling (M-2) |
| Malicious site (not approved) | Drain budget to approved merchant | 402 naming approved payTo | none | Budget drain | M-2 fix |
| Ledger observer | Take a paid resource | Present public tx hash first | none | Service theft | H-1 fix |
| Malicious owner | Withdraw everything | withdraw | By design, owner is custodian | | State custody model in docs |
| Replay, stale proof | Reuse proof | Resubmit | Nonce, state-derived inputs | none found | Keep tests |
| Front-running pay | Redirect payment | Copy proof | Merchant and amount are public inputs, agent auth required | none found | |
| Concurrent spend | Exceed cap | Parallel pays | Nonce serializes | none found | |
| Policy update race | Use old proof | | Commitment in inputs | Prover DoS until policy.json updated | Policy update tooling |
| RPC manipulation | Wrong reads | Prover or merchant RPC | Prover: fail closed | Merchant can be fooled by its RPC | Merchant uses a trusted RPC |
| Privacy leakage | Learn caps, merchants | Prover probing, events | Generic refusal | M-3, I-5 | Refusal budget, wording |
| Proof forgery | Pay outside policy | Know phase-2 secret | Two contributions | M-1 | Independent contributors |
| DoS on prover | Block payments | Flood with token | 20/min limit, localhost | Shared limit | Per-token limits |
| Supply chain | Compromise build | Dependencies, actions | Lockfiles, npm audit agent 0 | Web: 8 high via wallet kit (L-15), actions on tags (L-16) | Pin actions, review kit deps |
| CI injection | Run code in CI | Workflow inputs | Only writers can dispatch | L-14 | Pass inputs through env |
| Lost owner key | Funds stuck | | none | M-4 | Owner rotation or recovery |


## 11. Testing and build baseline

All commands run in a clone of the repo root on 20 December 2026, rustc 1.97.0, cargo 1.97.0, Node 22.23.5, npm 10.9.9, stellar-cli 30.1.0.

| Check | Command | Result |
| --- | --- | --- |
| Circuit and ceremony tests | cargo test --release --manifest-path zk/Cargo.toml | Exit 0. 13 passed, 0 failed. 66.6 s (ceremony tests about 60 s each) |
| Contract tests, real proofs | cargo test --release --manifest-path contracts/Cargo.toml | Exit 0. 15 passed, 0 failed. 7.1 s after build |
| Contract wasm build | (cd contracts && stellar contract build) | Build complete. verifier 5,861 B, wallet 9,529 B |
| Agent typecheck | (cd agent && npm run typecheck) | Exit 0 |
| Agent tests | (cd agent && npm test) | 7 passed, 0 failed |
| Web build (tsc + vite) | (cd web && npm run build) | Exit 0. Warning: chunk over 500 KB |
| Clippy | cargo clippy --release --all-targets, both workspaces | zk: 1 warning (needless clone in a test). contracts: 0 |
| rustfmt | cargo fmt --check, both workspaces | Not clean: 50 diff hunks in zk, 70 in contracts. No rustfmt.toml |
| Locked build | cargo metadata --locked --manifest-path contracts/Cargo.toml | Fails: contracts/Cargo.lock is stale |
| npm audit (prod deps) | npm audit --omit=dev | agent: 0. web: 29 (12 low, 9 moderate, 8 high), all high ones via the wallet kit's WalletConnect (@reown/appkit) chain and zod |

Not run, and why
- testnet demo and deploy: they send transactions, which Phase 0 forbids. Last run: GitHub Actions run 50616922815 on e085a9e, 20 December, passed.
- ceremony verify against the real ptau: needs the 2^13 ptau download, which this environment cannot reach. CI ceremony-check job passed on cd8919c.
- dashboard smoke: needs network access to testnet RPC from a browser. Last run on 20 December passed (see section 9).
- cargo audit: not installed. Installing tools is outside Phase 0.

Side effect found and undone: the contract test build rewrote contracts/Cargo.lock (adds stellar-strkey to zkpay's entry). I restored the file with git checkout, and the tree is clean. This is finding L-17.

Missing high-risk tests
- Merchant verifyPayment (no tests at all), including the H-1 race and a fake paid event.
- Prover server (auth, rate limit, refusal mapping, paused, bad input).
- set_agent rotation, unpause, withdraw over balance.
- End-to-end test on push (testnet demo is manual dispatch only).


## 12. Technical debt and operational gaps

- L-14 (LOW, confirmed): workflow inputs are pasted into shell (web-smoke.yml:31 inputs.wallet, ceremony.yml:55 inputs.action). Only users with write access can dispatch. Fix: pass through env variables.
- L-15 (LOW): 8 high advisories in web production dependencies, all through @creit.tech/stellar-wallets-kit's WalletConnect stack. npm audit fix --force would make breaking changes. Review when the kit updates.
- L-16 (LOW): GitHub Actions pinned by tag, not commit SHA. ci.yml has no permissions block.
- L-17 (LOW, confirmed): contracts/Cargo.lock out of date, so builds with --locked fail and plain builds rewrite it. CI does not use --locked.
- L-18 (LOW): no lint or format gate in CI. rustfmt not clean.
- I-10 (INFO): ceremony.yml commits as the owner's name and email. That email is already public in commit metadata once the repo is public.
- I-11 (INFO): README "about 0.6 s" proving time was not re-measured in this review.
- Docs are otherwise current with the code. The README's testnet IDs match the run on e085a9e, and keys/ has not changed since cd8919c, which that run used.


## 13. Capability feasibility

A. Proof-carrying payments (receipts)
- Feasible, low risk, no circuit change. Minimum receipt: {network, wallet, verifier, commitment, merchant, amount, asset, nonce, day, reference, tx hash, ledger}. All but reference exist today in the tx and paid event.
- On chain: add a reference (merchant challenge) argument to pay and to the paid event. Off chain: a JSON receipt plus a verify function that re-reads the tx and checks wallet wasm hash and verifier ID.
- Also fixes H-1 and L-10. Needs a wallet redeploy, not a new ceremony.

B. Task-bound financial mandates
- Fields: mandate_id, agent, task_id hash, budget, per_payment_limit, merchants, expiry, status, policy_commitment.
- Public or contract-checked: mandate_id, agent, expiry, status, cumulative spent. Committed and private: merchants, limits, budget.
- Current wallet holds one agent and one commitment. Mandates need a map mandate_id to {agent, commitment, expiry, spent, nonce}, and the circuit needs a mandate total (spent_in_mandate + amount ≤ budget) and probably a wallet or mandate id input (fixes I-1).
- Circuit change means new keys and a new phase-2 ceremony, then redeploy. Medium effort, 3 to 4 days with tests.

C. Controlled delegation
- Needs parent and child mandates, atomic reservation of budget from the parent, release on expiry or revoke, cumulative accounting, and concurrency rules.
- Can be done mostly on chain without new ZK (reservation is public accounting), but correctness and tests are heavy. High risk inside 9 days. Recommend Defer.

D. Risk monitoring
- From public events: payment bursts, budget burn rate, new merchant first seen, pause and policy changes. From the owner's prover log (private): refused attempts and probing (M-3).
- Monitoring and alerts only. Authorization stays in the contract. Feasible in the dashboard plus a prover counter. Low risk.


## 14. Architecture recommendations

Layering that fits the existing code
1. Owner platform and developer layer: web/, agent SDK, CLI.
2. Policy and ZK engine: zk/ (zkpay) and the owner's prover.
3. Mandate engine: new, inside the wallet contract and zkpay, not a separate system.
4. Enforcement: wallet and verifier contracts on Stellar.
Current boundaries are sound. No rewrite needed.

| Area | Class | Why |
| --- | --- | --- |
| Verifier contract | Preserve | Small, correct, immutable |
| Wallet pay path (nonce, state-built inputs, order of effects) | Preserve | Traced correct and tested |
| Circuit | Harden | Add wallet or mandate id input (I-1) when the circuit changes for mandates |
| Ceremony | Harden | Outside contributors, signed transcript, beacon (M-1, L-1) |
| Wallet admin | Build | Owner rotation or recovery (M-4) |
| Merchant verification | Harden | Payment reference (H-1), persistent redeemed store, wasm hash check |
| Agent | Harden | Price ceiling and origin pinning (M-2), idempotency (L-8) |
| Prover | Harden | Refusal budget and alerts (M-3), 400 for bad amounts, no internal errors out |
| Receipts | Build | Capability A |
| Mandates | Build | Capability B |
| Dashboard owner controls, alerts | Build | Gaps in section 9 |
| Run experience | Build | One start command (M-5) |
| CI hygiene | Harden | --locked, lint, pin actions, env inputs |
| Delegation | Defer | Risk and time |
| Multi-chain, escrow, reputation, marketplace, mainnet custody | Defer | Out of scope, mainnet needs an independent audit |


## 15. Roadmap (adjusted to the 29 December deadline)

The brief's ten phases do not fit in nine days. Recommended order, with acceptance criteria:

| Phase | Work | Acceptance |
| --- | --- | --- |
| 1 (Dec 21) | Requirements and architecture: pick scope from section 17, write the mandate and receipt specs | Owner signs off the spec |
| 2 (Dec 21-22) | Brand colour and dashboard direction, 2 to 3 options | Owner picks one |
| 3+4 (Dec 22-25) | Wallet: payment reference (H-1), owner rotation (M-4), mandates map, circuit with mandate budget and wallet id, new keys and ceremony with outside contributors if possible | All contract and circuit tests pass with real proofs, new negative tests for each fix |
| 5 (Dec 24-26) | Receipts, merchant verification upgrade, agent price ceiling and idempotency, prover refusal budget | Merchant and prover tests added, H-1 race test fails before and passes after |
| 6 (Dec 25-27) | Dashboard: revoke agent, mandate view, receipts, simple alerts | Smoke test against live testnet, phone width checked |
| 7 | Delegation | Deferred. Risk monitoring is folded into 5 and 6 |
| 8 (Dec 27-28) | Full testnet redeploy and demo, CI hygiene, docs honest pass | Testnet run with new IDs, README matches code |
| 9 (Dec 28-29) | One start command, video, submission text | A fresh clone runs with one command, the owner submits |


## 16. Prioritized backlog

Critical blockers: none found.

Before submission (recommended even with no new features)
1. Reword README:49 and prover-server.ts:5-6 so they match M-1 and M-3.
2. Fix H-1 or list it plainly under Limits.
3. One start command and a clearer setup note (M-5).
4. Refresh contracts/Cargo.lock (L-17).

Phase 1 to 6
- H-1 payment reference and receipts.
- M-2 agent price ceiling and origin pinning.
- M-3 refusal budget and owner alert.
- M-4 owner rotation or recovery.
- Mandates (capability B) with a new ceremony.
- Dashboard: revoke agent, mandates, receipts, alerts, history window note.
- Tests: merchant, prover, set_agent, withdraw edge cases.
- CI: --locked, clippy and fmt gates, pinned actions, env-passed inputs.

Later
- Signed ceremony transcript with beacon (L-1).
- Persistent merchant redeemed store (L-9), wasm hash check (L-10).
- Prover TLS and per-agent tokens (L-7).
- Bundle size (L-13).

Deferred
- Delegation, multi-chain, escrow, reputation, marketplace, mainnet custody (needs an independent audit first).


## 17. Phase 1 readiness decision

Decision: READY to start Phase 1, after the owner answers the decisions below. No CRITICAL findings. The one HIGH finding (H-1) affects merchant service delivery, not wallet funds.

Decisions for the owner
1. Scope before 29 December. Recommended: receipts with merchant binding (fixes H-1), task-bound mandates, risk alerts in the dashboard. Defer delegation.
2. Whether to change the circuit for mandates. This means new keys and a fresh phase-2 ceremony, and a redeploy.
3. Ceremony: reword the README now, and decide whether to invite outside contributors (friends, other builders) before the final keys.
4. One start command: a single script that checks tools and runs deploy then demo, or a Docker image.
5. Brand colour and dashboard direction (still open from 19 December).
6. Approval to edit code and commit for Phase 1 onward.

Prerequisites: the owner's answers to 1 to 6. No missing credentials or services block Phase 1.


## Confirmation

No implementation or repository modification was performed during this review. Builds and tests wrote only to ignored folders (target/, web/dist/). The one tracked file a build rewrote (contracts/Cargo.lock) was restored with git checkout, and the working tree at 615f15a was clean at the end (git status: no changes). No commits, pushes, deploys or transactions were made.
