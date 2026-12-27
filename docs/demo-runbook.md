# One-command demo

`scripts/start.sh` deploys your own wallet on Stellar testnet and runs the whole story against it. [Run it yourself](../README.md#step-3-run-an-agent-on-your-computer) in the main README covers the tools you need.

```text
scripts/start.sh [--fresh] [--ai] [--usdc] [--no-demo]
```

| Option | What it does |
| --- | --- |
| none | Deploys once, reuses that wallet on later runs, then runs the demo |
| `--fresh` | Deploys a new wallet even if one exists |
| `--ai` | An AI model gets a task and decides what to buy. Needs `agent/ai.env` |
| `--usdc` | The wallet holds and pays in Circle's testnet USDC. The owner swaps test XLM for it |
| `--no-demo` | Starts your prover and the two demo shops and keeps them running |

## What it does, in order

1. **Checks your tools.** Rust 1.93 or later with the `wasm32v1-none` target, Node 22.12 or later, npm, Stellar CLI 30 or later, curl, `sha256sum` and `timeout`. If one is missing, it says how to get it and stops. It installs no tools, only the agent's npm packages.
2. **Checks the network.** It stops unless every setting, and the RPC server's own answer, say Stellar testnet.
3. **Reuses or deploys.** If `deployments/testnet.local.json` exists and its wallet still answers, it goes to step 7.
4. **Creates five testnet accounts**, funded by Stellar's test faucet: an owner, an agent, two approved shops and one shop that is not approved.
5. **Builds** `zkpay` and both contracts.
6. **Deploys** the verifier and the wallet, writes a private policy (5 per payment, 12 in total), opens mandate 1 for 7 days, puts 50 XLM or 10 USDC in the wallet and pays for 30 days of storage.
7. **Starts the services:** your prover on port 4030, the approved shop on 4021 and the other shop on 4022. It reuses a service that is already running for this wallet, and stops if something else holds the port.
8. **Runs the demo.** Six steps, below. With `--ai`, a model decides what to buy instead.
9. **Prints where to look:** contract IDs, the explorer link, the logs and the command for your dashboard.

It stops only the programs that this run started, also when you press Ctrl+C.

## The six demo steps

| Step | Result |
| --- | --- |
| Buy a network snapshot for 0.1 | Paid. The shop sends the data |
| Someone copies that payment's transaction hash and asks for the same data | The shop refuses |
| Buy fee statistics for 0.2 | Paid |
| Ask for a report at 6 | The prover refuses. The private limit is 5 |
| Buy from a shop the mandate does not approve | The prover refuses |
| Buy from a site that is not on the agent's list | The agent refuses |

No refused step sends a transaction. Each purchase uses a fresh challenge, so no payment repeats by accident.

## Settings

| Variable | What it does |
| --- | --- |
| `MANDATE_DAYS` | How many days mandate 1 lasts. The default is 7 |
| `TTL_LEDGERS` | How long the network keeps your contracts. The default is 518400 ledgers, about 30 days |
| `RPC_URL` | Another testnet RPC server |

They count when the script deploys, so use them on the first run or with `--fresh`:

```bash
MANDATE_DAYS=30 scripts/start.sh --fresh
```

## Files it creates

Git ignores every one of these, so they stay on your machine. Do not share them.

| File | What is in it |
| --- | --- |
| `agent/.env` | The agent's testnet key and its token for your prover |
| `agent/agent-policy.json` | The sites the agent will pay, their addresses and its own price ceilings |
| `agent/ai.env` | Your model's API key, if you use one |
| `agent/owner.env` | Settings for your prover, and your admin token |
| `prover.json` and `mandates/` | Your private rules |
| `deployments/testnet.local.json` | Your contract IDs. Public values only |
| `.rua/` and `.run/` | Logs and records of the running services |

Only you can read the ones that hold a secret. The Stellar CLI keeps the account keys in its own folder, outside this repo. Their names start with `rua-`.
