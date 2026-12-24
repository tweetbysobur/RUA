# Deploy and upkeep

Stellar testnet only. Testnet transactions cannot be undone.

Network passphrase: `Test SDF Network ; September 2015`. RPC: `https://soroban-testnet.stellar.org`.

## Deploy your own wallet

Run it on your own machine, so you keep the keys.

```bash
(cd agent && npm ci)
MANDATE_DAYS=60 TTL_LEDGERS=1036800 scripts/start.sh --fresh
```

| Item | Value |
| --- | --- |
| New contracts | one verifier, one wallet. Their IDs are printed |
| Accounts, funded by friendbot | `rua-owner` (deploys, owns, pays upkeep), `rua-agent` (pays under mandate 1), `rua-shop` and `rua-cafe` (approved merchants), `rua-stranger` (not approved) |
| Fees | about 36 XLM for deploy and 30 days of lifetime, about 36 XLM more for 60 days |
| Wallet funds | 50 XLM. `withdraw` returns them |
| Agent payment | about 0.0033 XLM each |

`MANDATE_DAYS` sets how long the demo mandate lasts, 7 by default. `TTL_LEDGERS` sets how long the contracts stay live: 17,280 ledgers is about a day, and 1,036,800 is about 60 days.

Expected code hashes with Stellar CLI 30.1.0 and rustc 1.100.1:

| Contract | WASM hash |
| --- | --- |
| Wallet | `0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb` |
| Verifier | `8ba5c89c9602f5aac8eeb1b247d68723cabd2c295ec9f24afab17766a8c20e5f` |

Keys stay in the Stellar CLI's identity store. Agent and owner secrets go to git-ignored files readable only by you. Back them up and never paste them anywhere.

## Run the acceptance checks

About 20 minutes of real testnet transactions: mandates, payments, pause, revoke, expiry, policy change, a 1 XLM withdrawal, owner change and recovery.

```bash
cd agent
OWNER_SECRET=$(stellar keys secret rua-owner) node --import tsx acceptance.ts
cd ..
scripts/extend-ttl.sh 1036800
```

The secret is passed only in the environment of that command. Results land in `acceptance.md` and `acceptance.json` and hold public values only. If the run stops during an owner change or recovery, check `status` before using the wallet again.

## Manage it from the dashboard

Hand ownership to an account in your browser wallet:

```bash
stellar contract invoke --id <wallet> --source-account rua-owner --network testnet --send=yes \
  -- propose_owner --new_owner <G address>
```

Then open the dashboard, connect that account on testnet, check the contract ID and press Accept ownership. Nothing changes until you accept. After that, only the new owner can move ownership.

## Upkeep

- Run `scripts/extend-ttl.sh` after every new mandate, which starts with about 7 days, and again before the earliest expiry it printed.
- It covers the wallet, the verifier, their code, the mandates and the wallet's token balance.
- It needs `deployments/testnet.local.json`, the Stellar CLI and the agent's packages. It needs no owner authority and moves no wallet funds.
