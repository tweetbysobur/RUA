# RUA design docs

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

Repository: github.com/tweetbysobur/rua, branch main, commit 615f15a

Inputs: the Phase 0 review (phase0-review.md), the owner's Phase 1 decisions, the current source.

Diagrams are written in Mermaid so they stay editable as text. They render on GitHub and at mermaid.live.

Each design was checked against the source at 615f15a before it was written down. Where a point is an estimate or still needs a measurement, it says so.

## Executive summary and scope confirmation

RUA moves from one wallet-wide private policy to task-bound mandates. Each mandate gives one agent a private merchant list, a per-payment limit and a cumulative budget, with a public validity window and status that the contract enforces. Every payment also carries a one-time merchant challenge, so a merchant can tell the payer apart from someone who copied a public transaction hash. That closes H-1 and gives every payment a receipt that anyone can check against the ledger.

Scope confirmed by the owner
- In: payment receipts with merchant binding, task-bound mandates, dashboard risk alerts, hardening for M-2, M-3 and M-4, one startup script, tests and honest docs.
- Circuit change: approved. It forces new keys and a fresh phase-2 ceremony.
- Ceremony: same process and same contributor set (a GitHub Actions run and the build workspace). The docs will say plainly that these contributors were not independent.
- Brand: keep and refine the current monochrome document style.
- Implementation: approved from Phase 1 onward, behind gates. Deployment still needs a separate yes (Gate D).
- Deferred: delegation, multi-chain, escrow, reputation, autonomous policy changes, marketplace, mainnet custody.

What changes, in one line each
- Wallet v2: a new contract (the current one cannot be upgraded) with mandates, payment references, owner rotation and time-locked recovery.
- Circuit v2: proves membership, per-payment limit and remaining mandate budget. Binds every proof to network, wallet and mandate. Cheaper range checks.
- Agent: hash-locked payment references, an origin allowlist with price ceilings, and idempotent retries.
- Merchant: persistent one-time challenges, hash-lock redemption, and a trust list of wallet code and verifier IDs.
- Prover: one token per agent, scoped to mandates, with refusal budgets, lockout and owner-only diagnostics.
- Dashboard: mandates, activity with receipts, alerts, owner rotation and recovery.
- scripts/start.sh: one command that checks tools, refuses anything but testnet, deploys once, runs the demo and prints where to look.

Where each artifact lives

| Artifact | File |
| --- | --- |
| Product Requirements Document | prd.md |
| System Architecture Document | architecture.md |
| Mandate Protocol Specification | mandate-protocol.md |
| ZK Circuit Specification | circuit.md |
| Payment Challenge and Receipt Specification | receipts.md |
| Threat Model and Security Requirements | security.md |
| Dashboard Functional Specification | dashboard.md |
| Demo Runbook | demo-runbook.md |
| Implementation Plan | implementation-plan.md |
| Decision Log | decisions.md |

The files below hold these sections.

Readiness: the design passes Gate A and Gate B in this report. The first implementation task is in implementation-plan.md.

## Current repository baseline

Re-checked on 21 December 2026.

| Item | Result |
| --- | --- |
| Branch and commit | main at 615f15a, same as Phase 0. origin/main also 615f15a |
| Working tree | clean |
| Circuit and ceremony tests | 13 passed, 0 failed |
| Contract tests with real proofs | 15 passed, 0 failed |
| Agent tests | 7 passed, 0 failed |
| Known side effect | Building the contracts rewrites contracts/Cargo.lock (stale, L-17). Restored after the run |

Details re-verified for this design
- The wallet builds public inputs itself and checks the proof before any write (contracts/wallet/src/lib.rs:139-179).
- The verifier rejects inputs at or above the scalar modulus and wrong input counts (contracts/verifier/src/lib.rs:65-97).
- The phase-2 code reads any ptau with at least the needed power (zk/src/ceremony.rs read_ptau), so a larger Hermez file can be used if the new circuit grows.
- The merchant accepts a bare transaction hash (agent/src/merchant.ts:105-126). This is H-1.
- Contracts have no upgrade entry point, so every contract change in this plan is a new deployment.

## Files

- [Product requirements](prd.md)
- [System architecture](architecture.md)
- [Mandate protocol](mandate-protocol.md)
- [ZK circuit v2](circuit.md)
- [Payment challenge and receipts](receipts.md)
- [Security design, risk alerts and threat model](security.md)
- [Owner dashboard](dashboard.md)
- [One-command demo](demo-runbook.md)
- [Tests, implementation plan and readiness](implementation-plan.md)
- [Decision log](decisions.md)
- [Phase 0 review](phase0-review.md)
