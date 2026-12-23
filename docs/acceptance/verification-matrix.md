# Testnet verification matrix

As of 23 December 2026. RUA is not production-ready and has had no independent external audit.

## Verdict

V2 acceptance is **not complete**. Most contract behaviour passed on live testnet. Open: the balance lifetime, owner controls through the dashboard, and a deployment whose keys the owner holds.

## Evidence key

| Key | Meaning |
| --- | --- |
| ACC | CI run 51142385841, `testnet acceptance`, commit 4858488, 32 of 32 checks, real transactions |
| VER | CI run 51147653658, `verify live deployment` (branch `verify-v2`), 56 passed, reads and simulations only |
| READ | Read-only RPC `getLedgerEntries`, 23 December, ledger 6397897 |
| CODE | Tests run locally on branch `v2-remediation`. Not run in CI yet |

Deployment: wallet `CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW`, verifier `CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA`. Transaction hashes are in the run logs and the README.

A code pass is not a live pass. The two columns are separate.

| Requirement | Code | Live testnet | Evidence |
| --- | --- | --- | --- |
| On-chain WASM matches the source | | PASS | VER D-02, D-03. Wallet `0de35e2f...c1fb`, verifier `8ba5c89c...0e5f` |
| Verifier key matches `keys/vk.json` and circuit v2 | PASS | PASS | VER K-01, K-02. CODE ceremony verify |
| Valid payments, events, token transfers, totals | PASS | PASS | VER P-01 to E-12, A-01, A-03, A-06 |
| Proof bound to merchant, amount, mandate, spent, counter | PASS | PASS (simulated) | VER Z-01 to Z-08, W-02 to W-05 |
| Replay and reused reference refused | PASS | PASS (simulated) | VER W-01, W-08 |
| Proof for another wallet refused | PASS | NOT VERIFIED | CODE |
| R-02: payment pays no code rent | PASS | PASS | VER R-01, R-02 (rent 9,670) |
| Direct `verify` and refused payments change nothing | PASS | NOT VERIFIED | CODE |
| Fee cap refuses before signing | PASS | PASS | ACC F-01, F-02 |
| Fee cap boundaries, missing estimate, bad setting | PASS | NOT VERIFIED | CODE `fee.test.ts` |
| Policy refusals send no transaction | PASS | PASS | ACC demo log, over limit, unapproved merchant, unlisted site |
| Cost of a payment that fails on chain | | NOT VERIFIED | |
| Cumulative budget: pay to it, then refused | PASS | PASS | ACC B-01 to B-03 |
| Short-window expiry, not-yet-started | PASS | PASS | ACC T-01, T-03, T-04 |
| Completed mandate is final | PASS | PASS | ACC T-02 |
| Wallet pause and resume stop and restore payments | PASS | PASS | ACC P-01, P-02 |
| Mandate pause, resume, revoke | PASS | PASS | ACC M-01 to M-04 |
| Policy replacement voids old proofs | PASS | PASS | ACC R-01, R-02 |
| Owner change, both sides | PASS | PASS | ACC O-01, O-02, O-04 |
| Old owner refused after a change | PASS | NOT VERIFIED | ACC O-03 was refused by the client library, not the chain |
| Recovery: start, cancel, delay, finish | PASS | PASS | ACC V-01 to V-05 |
| Agent cannot perform owner or recovery actions | PASS (all 14 calls) | PASS for withdraw, revoke, propose owner, start recovery (simulated, enforced auth). NOT VERIFIED for the rest | VER U-03 to U-07 |
| H-1: copied transaction hash refused | PASS | PASS | ACC H-04 |
| Second presenter without the secret refused | PASS | PASS | ACC H-03 |
| Second presenter refused after a merchant restart | PASS | NOT VERIFIED | CODE `merchant.test.ts` |
| Receipts checked against trusted code, verifier, network, ledger, amount, reference | PASS | PASS | VER C-01 to C-32 |
| D-06: contracts, code and mandates outlive judging | | PASS until about 20 February 2027 | VER D-07, READ. The judging date is not recorded in the repository |
| D-06: wallet token balance outlives judging | PASS | **FAIL** until about 21 January 2027 | READ, ledger 6906874 |
| Live balance extension | | BLOCKED (needs approval) | Runbook checkpoint 1 |
| Deployment the owner can still operate | | **FAIL** | Keys were not kept after ACC |
| Fresh clone deploys with `start.sh` | PASS | NOT VERIFIED | CODE S-05 |
| Owner controls through the dashboard with a wallet | | NOT VERIFIED | |
| Dashboard values match chain, field by field | | NOT VERIFIED | |

## Local results

Run on 23 December with rustc 1.97.0 and Node 22.

| Command | Result |
| --- | --- |
| `cargo fmt --manifest-path zk/Cargo.toml --check`; `(cd contracts && cargo fmt --all --check)` | pass |
| `cargo clippy --release --locked --manifest-path zk/Cargo.toml --all-targets -- -D warnings` | pass |
| `cargo clippy --release --locked --manifest-path contracts/Cargo.toml --all-targets -- -D warnings` | pass |
| `cargo test --release --locked --manifest-path zk/Cargo.toml` | 16 passed |
| `cargo test --release --locked --manifest-path contracts/Cargo.toml` | 21 passed |
| `zk/target/release/zkpay ceremony verify --ptau <file> --keys keys` | keys check out, 2 contributions |
| `(cd agent && npm ci && npm run typecheck && npm test)` | 43 passed |
| `(cd web && npm ci && npm run build && npm test)` | build passes (chunk size warning), 6 passed |
| `bash -n scripts/*.sh && scripts/test-start.sh` | 11 passed |

Not run here: the contract WASM build (needs Stellar CLI 30) and `acceptance.ts` (needs live testnet transactions; type check only).

## Known limitations

- **Trusted setup.** Both phase 2 contributions came from the builder's own environments. Whoever holds both secrets could forge proofs.
- **No external audit.** This review is not an audit.
- **The payment header is a bearer secret.** Anyone who gets the full `PAYMENT-SIGNATURE` header can fetch the resource again. The demo runs over localhost HTTP.
- The prover can be probed slowly (M-3). One owner key. Alerts cover only recent ledgers.
- The verify run lives on the unmerged `verify-v2` branch and checks fixed contract IDs.
- The 21 December verification report was not available to this review. R-02 and D-06 were rebuilt from CI logs, source and ledger reads.
