# RUA docs

RUA is a privacy-preserving financial authority protocol built on Stellar. It enables autonomous AI agents to make payments without giving them unrestricted access to an owner's funds. Every payment carries a zero-knowledge proof that it fits the limits, and a smart contract on Stellar testnet checks it.

You can read these pages on the site too: https://rua.abdulsobur.xyz/docs/

New here? Start with the [main README](../README.md). It says what RUA is, who it is for and how to run it.

## Use it

| Page | What it covers |
| --- | --- |
| [What RUA is](overview.md) | The definition, the problem, the parts, a payment step by step, who it is for |
| [Use RUA with your own agent](your-own-agent.md) | Your own rules, your own mandate, paying from your code, selling to RUA agents |
| [Owner dashboard](dashboard.md) | Running it, its settings and every screen |
| [One-command demo](demo-runbook.md) | What `scripts/start.sh` does, step by step |
| [Deploy and upkeep](operations.md) | A wallet that lasts, moving ownership to your browser wallet, cleaning up |

## How it works

| Page | What it covers |
| --- | --- |
| [System architecture](architecture.md) | The parts, one payment from start to end, who trusts whom |
| [Mandate protocol](mandate-protocol.md) | What the contract stores, its calls and events, what always holds |
| [ZK circuit](circuit.md) | What a proof shows, and what ties it to one payment |
| [Payment challenge and receipts](receipts.md) | The x402 messages, how a shop knows who paid, what a receipt proves |
| [Security design](security.md) | Agent and prover rules, recovery, alerts, threat model |
| [Keys](../keys/README.md) | The public proving and verification keys, and how to check them |

## How it was built

| Page | What it covers |
| --- | --- |
| [Product requirements](prd.md) | Use cases, requirements and the test behind each one |
| [Testing](testing.md) | Test suites, testnet runs and interface checks |
| [Decision log](decisions.md) | Design choices and why |
| [Brand and interface guide](brand/README.md) | Colours, type, motion, components, screenshots |

Diagrams are Mermaid. GitHub draws them, and you can edit them as text. The site shows drawings made from the same text. After you change a diagram, run `node scripts/diagrams.mjs` in `web/`.
