# Tests, implementation plan and readiness

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 13. Test matrix

All existing tests must keep passing (35 today). Contract tests use real Groth16 proofs from the v2 test keys. No mocked proofs anywhere in the authorization path.

| ID | Test | Location | Expected |
| --- | --- | --- | --- |
| Z-01 | Valid payment inside mandate proves and verifies | zk/src/lib.rs tests | ok |
| Z-02 | Over per-payment limit | zk tests | no proof |
| Z-03 | spent + amount over budget | zk tests | no proof |
| Z-04 | Unapproved or zero merchant | zk tests | no proof |
| Z-05 | Changed context, nonce, spent or commitment | zk tests | verify false |
| Z-06 | Field-edge values (2^64 - 1, r - 1, r) | zk tests | correct accept or reject |
| Z-07 | Ceremony from test ptau with two contributions proves, tampering caught | zk/src/ceremony.rs tests | as today |
| C-01 | create_mandate stores and emits | contracts/wallet/src/test.rs | ok |
| C-02 to C-04 | Limit, budget, merchant enforced end to end | wallet tests | ProofRejected or no proof |
| C-05 to C-08 | Paused wallet, paused, revoked, completed, not started, expired mandate | wallet tests | matching error, no transfer |
| C-09 | Proof for wallet A on wallet B (same policy file) | wallet tests | ProofRejected |
| C-10 | Proof for mandate 1 on mandate 2 | wallet tests | ProofRejected |
| C-11 | Replay after payment | wallet tests | ProofRejected |
| C-12 | Proof after policy replacement | wallet tests | ProofRejected |
| C-13 to C-16 | Status transitions, terminal states, window change | wallet tests | allowed and refused transitions |
| C-17 | paid event carries reference | wallet tests | ok |
| C-18 | Reused reference | wallet tests | ReferenceUsed, no transfer |
| C-19 to C-24 | Owner rotation, recovery start, cancel, early finish, finish after delay, recovery cannot pay or withdraw | wallet tests | as specified |
| C-25 | Two payments built on the same nonce | wallet tests | second ProofRejected |
| C-26 | context() and merchant_id() match zkpay vectors | wallet tests | equal |
| M-01 | Copied hash and reference without secret (H-1 regression) | agent/test/merchant.test.ts | 402. Served on current code, so it fails before the fix |
| M-02 | Wrong secret, expired challenge, terms mismatch | merchant tests | 402 |
| M-03 | Double redemption by another presenter | merchant tests | 402 |
| M-04 | Same payer retries with same secret | merchant tests | served again |
| M-05 | Fake contract emits paid and transfers | merchant tests | 402 untrusted wallet |
| R-01 to R-05 | verifyReceipt passes real receipt, fails each tampered field, wrong network, untrusted wallet | agent/test/receipt.test.ts | per field |
| A-01 to A-06 | Origin not listed, payTo mismatch, over ceiling, wrong asset, wrong network, cross-origin resource or redirect | agent/test/agent.test.ts | refused before proof request |
| A-07 | Uncertain submit then retry | agent tests | no second payment, reference_used checked |
| P-01 to P-06 | Bad token, token for another mandate, rate limit, refusal budget and lockout, generic refusal body, admin endpoint needs admin token | agent/test/prover.test.ts | as specified |
| D-01 to D-04 | Burst, refusal, first-merchant and recovery alerts fire on fixture events and never call a contract | web tests | alert produced, no write |
| S-01 to S-04 | start.sh refuses mainnet passphrase, refuses wrong RPC network, reuses deployment, cleans up on failure | scripts/test-start.sh in CI | as specified |
| E-01 | Full testnet demo, including observer and bad-origin steps | testnet workflow | all outcomes as specified |
| E-02 | Fresh-clone run of start.sh | testnet workflow | completes with one command |

CI gates added: cargo build --locked, clippy with warnings as errors, rustfmt check (after one formatting commit), agent and web tests, ceremony verify, start.sh guard tests.


## 14. Implementation plan

Each task ends with its tests green and one or more commits authored as Buhari Sobur. Rollback for every task before Gate D is git revert of its commits, since nothing is deployed until then.

| Task | Work | Files | Depends on | Tests |
| --- | --- | --- | --- | --- |
| T0 | Add Phase 1 docs to docs/, fix contracts/Cargo.lock, correct the README ceremony and prover claims | docs/, contracts/Cargo.lock, README.md, agent/src/prover-server.ts comment | none | existing 35 |
| T1 | H-1 on the current wallet: reference argument, temporary Ref storage, paid event with reference, merchant challenge store and hash-lock redemption, trusted wasm hash and verifier, agent secret and pending record, receipt module | contracts/wallet/src/lib.rs, test.rs, agent/src/merchant.ts, payment.ts, agent.ts, wallet.ts, new agent/src/challenge-store.ts, receipt.ts, tests | T0 | C-17, C-18, M-01 to M-05, R-01 to R-05, A-07 |
| T2 | Wallet v2 mandates: storage, lifecycle, pay order, events, owner rotation and recovery | contracts/wallet/src/lib.rs, test.rs | T1 | C-01 to C-16, C-19 to C-26 (with T3 keys) |
| T3 | Circuit v2, shared context and task hash module, zkpay mandate commands, test keys | zk/src/lib.rs, new zk/src/context.rs, main.rs | T0 | Z-01 to Z-07 |
| T4 | New ceremony (same process and contributors), CI ceremony-check update | keys/, .github/workflows/ceremony.yml, ci.yml | T3 | ceremony verify in CI |
| T5 | Agent: allowlist, ceiling, redirects, mandate id | agent/src/agent.ts, new agent/src/agent-policy.ts, agent-policy.example.json | T1 | A-01 to A-06 |
| T6 | Prover v2: per-token scope, quotas, lockout, generic answers, admin events | agent/src/prover-server.ts, new prover-config.ts | T2, T3 | P-01 to P-06 |
| T7 | Dashboard v2: routes, mandates, activity, receipts, alerts, owner and recovery controls | web/src/*, web/index.html | T1, T2 | D-01 to D-04, smoke |
| T8 | scripts/start.sh, guard tests, demo steps for observer and bad origin | scripts/ | T2 to T6 | S-01 to S-04 |
| T9 | CI hygiene: --locked, clippy, fmt, pinned actions, env-passed inputs | .github/workflows/* | T0 | CI green |
| Gate D | Owner approval, then testnet deploy and full demo | | T1 to T9 | E-01 |
| T10 | Docs, README limits, receipts guide, video script | README.md, docs/ | Gate D | E-02, doc review |

Schedule against the 29 December 20:00 UTC close

| Day | Tasks |
| --- | --- |
| Dec 21 | T0, T1 |
| Dec 22 | T1 finish, T3 |
| Dec 23 | T2, T4 |
| Dec 24 | T5, T6 |
| Dec 25 to 26 | T7 |
| Dec 26 | T8, T9 |
| Dec 27 | Gate D: approval, deploy, E-01 |
| Dec 28 | T10, E-02, fixes |
| Dec 29 | Buffer, owner submits |

Rollback after Gate D: the old v1 contracts remain on testnet and keep working with the old keys at their commit. If v2 fails on testnet, the README can point back to the v1 deployment while v2 is fixed. No funds beyond testnet XLM are at stake.


## 16. Readiness and first task

Gate A (design complete): passed. PRD, architecture, mandate, circuit, receipt, threat model and test plan are consistent with each other and with the source at 615f15a.
Gate B (invariants): passed. Budget accounting, nonce scope, context binding, challenge and hash lock, revocation and expiry each have one owner in the design and a test.

First implementation task: T0, then T1.

T0, small and safe
- Add docs/ with this blueprint split into the ten artifacts.
- Regenerate contracts/Cargo.lock so --locked builds pass.
- README: replace "No single person made the proving keys" with the honest phase-2 statement. Fix the prover file comment that says the agent learns nothing.
- Tests: existing 35 stay green. Rollback: git revert.

T1, the H-1 fix
- Files: contracts/wallet/src/lib.rs and test.rs, agent/src/merchant.ts, payment.ts, agent.ts, wallet.ts, new challenge-store.ts and receipt.ts, new tests.
- Dependencies: none beyond T0. No circuit or key change.
- Tests: M-01 written first and shown failing against the current merchant, then C-17, C-18, M-02 to M-05, R-01 to R-05, A-07.
- Rollback: git revert. Nothing is deployed in T1.


Confirmation: Phase 1 produced design documents only. No repository files, keys or contracts were changed, nothing was committed, and nothing was deployed.
