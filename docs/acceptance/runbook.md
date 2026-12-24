# Deployment and acceptance runbook

Testnet only. RUA is not production-ready and has had no independent external audit.

Network passphrase: `Test SDF Network ; September 2015`. RPC: `https://soroban-testnet.stellar.org`.

Stop at every checkpoint. Do not go on without the owner's explicit approval. Testnet transactions cannot be undone, and fees and rent are not refunded.

## Checkpoint 1: keep the current wallet's balance live (optional)

Do this if the current deployment must stay readable past 21 January 2027.

- Action: one `ExtendFootprintTTL` transaction.
- Entry: the balance of wallet `CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW` in the native token contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`.
- Signer: any funded testnet account. No owner authority is needed. No funds move.
- Cost: about 0.015 XLM (simulated resource fee 150,405 stroops on 23 December, plus the inclusion fee).
- Lasts: 1,036,800 ledgers, about 60 days from the day it runs.

```bash
stellar contract extend --network testnet --source-account <funded-identity> \
  --id CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  --key-xdr AAAAEAAAAAEAAAACAAAADwAAAAdCYWxhbmNlAAAAABIAAAABbgCvr6q9PLvvWSoYmhKlAWLNyDU04St9NpwRANEw8iU= \
  --durability persistent --ledgers-to-extend 1036800 --ttl-ledger-only
```

This exact command has not been run. It prints the new expiry ledger.

## Checkpoint 2: deploy a fresh instance

The code fixes do not need this. It is needed for a wallet the owner can operate, because the keys of the current one were not kept.

Run it on the owner's machine, not in CI. CI runners throw the keys away.

Present before approval:

| Item | Value |
| --- | --- |
| Source commit | the reviewed commit of `v2-remediation`. Contracts are unchanged since 4858488 |
| Wallet WASM hash | `0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb` |
| Verifier WASM hash | `8ba5c89c9602f5aac8eeb1b247d68723cabd2c295ec9f24afab17766a8c20e5f` |
| Contract IDs | one new verifier, one new wallet. Printed by the deploy |
| Accounts | `rua-owner` (deploys, owns, pays upkeep), `rua-agent` (pays under mandate 1), `rua-shop`, `rua-cafe` (approved merchants), `rua-stranger` (not approved). All funded by friendbot |
| Permissions | owner: everything on the wallet. Agent: `pay` within its mandate. Recovery address: none after the run |
| Fees | about 36 XLM for deploy and 30 days of lifetime, about 36 XLM more to reach 60 days (owner fees of the 22 December run: 72 XLM in total) |
| Funds | 50 XLM moved into the wallet |
| Agent payment | about 0.0033 XLM each |
| TTL actions | `extend-ttl.sh` at deploy and again after the acceptance run |
| Rollback | none. `withdraw` returns wallet funds. A bad deployment is left unused |

The hashes come from the CI toolchain (Stellar CLI 30.1.0, rustc 1.100.1). If a build gives other hashes, stop and find out why.

Ask the owner for the judging end date first. Set `TTL_LEDGERS` to cover it (17,280 ledgers a day).

```bash
(cd agent && npm ci)
TTL_LEDGERS=1036800 scripts/start.sh --fresh
```

Keys stay in the Stellar CLI's identity store. Agent and owner secrets go to git-ignored files readable only by you. Back these up. Do not paste them anywhere.

## Checkpoint 3: run the acceptance checks

About 20 minutes. Real transactions: mandates, payments, pause, revoke, expiry, policy change, withdraw of 1 XLM, owner change and recovery. It creates two throwaway accounts with friendbot.

```bash
cd agent
OWNER_SECRET=$(stellar keys secret rua-owner) node --import tsx acceptance.ts
cd ..
scripts/extend-ttl.sh 1036800
```

The secret is passed only in the environment of that command. Results land in `acceptance.md` and `acceptance.json` (public values only).

Expected: all checks pass. If one fails, stop. Do not work around it. If it stops during an owner change or recovery, the wallet may be left with another owner or a pending takeover: keep the terminal output and check `status`.

## Checkpoint 4: hand the wallet to the owner's Stellar account

So the dashboard can manage it. Run this after the acceptance run, which needs the CLI owner key.

1. The owner gives their public `G...` address. Never ask for a secret key or recovery phrase. The account must be funded on testnet.
2. After approval:

```bash
stellar contract invoke --id <wallet> --source-account rua-owner --network testnet --send=yes \
  -- propose_owner --new_owner <G address>
```

3. The owner opens the dashboard, connects their wallet on testnet, checks the contract ID and presses Accept ownership. They sign in their own wallet.

Until step 3, nothing has changed. After it, only the new owner can move ownership back. `extend-ttl.sh` keeps working, because extension needs no owner authority.

## Checkpoint 5: owner controls and dashboard

With the owner's wallet connected:

1. Compare each dashboard value with `npm run agent -- status`: owner, balance, paused, mandates, spent, payment count, end time, status.
2. Pause, confirm a payment is refused, resume.
3. Create a mandate, then run `scripts/extend-ttl.sh` again so it is covered.
4. Record transaction hashes and ledgers.

Pausing and mandate changes are signed transactions and need the owner's approval.

## Upkeep

- Run `scripts/extend-ttl.sh` after every new mandate. A new mandate starts with about 7 days.
- Run it again before the earliest expiry it printed.
- It needs `deployments/testnet.local.json`, the Stellar CLI and the agent's packages.

## Records to keep

Commit, WASM hashes, contract IDs, transaction hashes, ledger numbers, CI run IDs, `acceptance.json`, expected and actual results. Update the README's deployment table only if the owner approves. Keep the earlier deployments listed as history.
