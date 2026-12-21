# One-command demo

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 11. One-command demo: scripts/start.sh

Usage: scripts/start.sh [--fresh] [--no-demo]

Sequence
1. Preflight: rustc 1.85 or later, wasm32v1-none target, Node 22.12 or later, npm, stellar CLI 30 or later, curl. Each missing tool prints the exact install command and the script stops. It never installs anything by itself.
2. Network guard: NETWORK must be "testnet" and the passphrase must be "Test SDF Network ; September 2015". RPC_URL, if set, must answer getNetwork with that passphrase. Anything else stops the script.
3. Build: zkpay and both contracts (cached by cargo).
4. Deploy or reuse: if deployments/testnet.local.json exists and its wallet still answers on testnet, reuse it. Otherwise (or with --fresh) create testnet identities funded by friendbot, deploy verifier and wallet v2, write a demo mandate policy, create the mandate, and fund the wallet with 50 XLM.
5. Write env and config files with mode 600. Print no secret values.
6. Services: start prover and two merchants with PID files in .run/. If a port is already serving the matching service (checked by a /health endpoint that returns the wallet ID), reuse it. If a port is taken by something else, stop with a clear message.
7. Demo (skipped with --no-demo): two allowed purchases, one over the limit, one unapproved merchant, one observer trying to redeem a copied hash, one fetch from an origin not on the allowlist. Each step prints the outcome and tx hash.
8. Final status: contract IDs, mandate id, log paths, and the dashboard command (cd web && npm run dev).
9. Exit and Ctrl+C stop only the processes this run started. A rerun never redeploys unless --fresh, and each purchase uses a fresh challenge, so no payment repeats by accident.

Secrets stay in agent/.env, agent/owner.env, prover.json and mandate files, all git-ignored and mode 600.
