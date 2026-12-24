# RUA docs

Start with the [main README](../README.md): what RUA is, how to run it, the testnet deployment and its limits.

RUA gives each agent a task-bound mandate: a private merchant list, a per-payment limit and a total budget, with a public time window and status that the contract enforces. Every payment carries a one-time merchant challenge, so a merchant can tell the payer apart from someone who copied a public transaction hash.

| Page | What it covers |
| --- | --- |
| [Product requirements](prd.md) | Who it is for, use cases, requirements and the test behind each one |
| [System architecture](architecture.md) | Components, payment sequence and trust zones |
| [Mandate protocol](mandate-protocol.md) | Contract state, lifecycle, events and invariants |
| [ZK circuit](circuit.md) | Inputs, constraints, public input binding, trusted setup |
| [Payment challenge and receipts](receipts.md) | x402 messages, the hash lock, receipt schema and checks |
| [Security design](security.md) | Agent rules, prover rules, recovery, alerts, threat model |
| [Owner dashboard](dashboard.md) | Screens, states and data sources |
| [Brand and interface guide](brand/README.md) | Colours, type, motion, components, screenshots |
| [One-command demo](demo-runbook.md) | What `scripts/start.sh` does, step by step |
| [Testing](testing.md) | Test suites, testnet acceptance run and interface checks |
| [Deploy and upkeep](operations.md) | Deploying your own wallet and keeping it live |
| [Decision log](decisions.md) | Design choices and why |

Diagrams are Mermaid, so they render on GitHub and stay editable as text. Where a design page and the code differ, the code and the main README are right.
