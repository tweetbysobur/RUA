# Deploy and upkeep

For a wallet you want to keep longer than the demo needs. Stellar testnet only. Testnet transactions cannot be undone.

Network passphrase: `Test SDF Network ; September 2015`. RPC: `https://soroban-testnet.stellar.org`.

## Deploy your own wallet

Run it on your own machine, so you keep the keys. This one lasts 60 days:

```bash
MANDATE_DAYS=60 TTL_LEDGERS=1036800 scripts/start.sh --fresh
```

Add `--usdc` to hold and pay in Circle's testnet USDC.

| Item | Value |
| --- | --- |
| New contracts | one verifier, one wallet. Their IDs are printed |
| Accounts, funded by friendbot | `rua-owner` (deploys, owns, pays upkeep), `rua-agent` (pays under mandate 1), `rua-shop` and `rua-cafe` (approved merchants), `rua-stranger` (not approved) |
| Fees | about 36 XLM for deploying and 30 days of storage, about 36 XLM more for 60 days. All of it free testnet XLM |
| Wallet funds | 50 XLM, or 10 USDC with `--usdc`. `withdraw` returns them |
| Fee per payment | 0.0026 to 0.0033 XLM, measured on testnet |

`MANDATE_DAYS` sets how long mandate 1 lasts, 7 by default. `TTL_LEDGERS` sets how long the contracts stay live: 17,280 ledgers is about a day, and 1,036,800 is about 60 days.

With Stellar CLI 30.1.0 and Rust 1.100.1 the code hashes are:

| Contract | WASM hash |
| --- | --- |
| Wallet | `0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb` |
| Verifier | `8ba5c89c9602f5aac8eeb1b247d68723cabd2c295ec9f24afab17766a8c20e5f` |

Another Rust version builds slightly different files, so your hashes can differ. `scripts/deploy.sh` records the hashes of your own build and gives them to your shop and your dashboard.

Keys stay in the Stellar CLI's identity store. Agent and owner secrets go to files that git ignores and only you can read. Back them up and never paste them anywhere.

## Run the acceptance checks

About 20 minutes of real testnet transactions: mandates, payments, pause, revoke, expiry, policy change, a 1 XLM withdrawal, owner change and recovery.

```bash
cd agent
OWNER_SECRET=$(stellar keys secret rua-owner) node --import tsx acceptance.ts
cd ..
scripts/extend-ttl.sh 1036800
```

The secret is passed only in the environment of that command. Results land in `acceptance.md` and `acceptance.json` in the top folder and hold public values only. If the run stops during an owner change or recovery, check `status` before using the wallet again.

## Manage it from the dashboard

Hand ownership to an account in your browser wallet. Put in your wallet's contract ID and that account's address:

```bash
stellar contract invoke --id C... --source-account rua-owner \
  --network testnet --send=yes -- propose_owner --new_owner G...
```

Then open the dashboard, press **Sign in** with that account on testnet, check the contract ID and press **Accept ownership**. Nothing changes until you accept. After that, only the new owner can move ownership, and `rua-owner` can no longer create mandates or withdraw.

## Turn on the AI shopper on your site

You can ask questions on the **AI shopper** page only when the site has a model. On Vercel, open the project's **Settings**, then **Environment Variables**, add `AI_API_KEY` as a secret, and deploy again.

| Name | Value |
| --- | --- |
| `AI_API_KEY` | The API key of your AI service. Needed |
| `AI_BASE_URL` | Its address |
| `AI_MODEL` | Its model |
| `AI_SPARE_MODEL` | Optional. Asked when the first model is busy or silent for 25 seconds |

With a [Fortytwo](https://platform.fortytwo.network) or Z.ai key, set only the key. The site picks the service from it, and uses `qwen/qwen4-35b-a3b` with `fortytwo/laser-blue` as the spare, or `glm-5.3`. For any other service, set the address and the model too.

Anyone who opens the site can use the shopper, and you pay for the model. The function takes only shopping tasks of up to 300 characters, and slows down a visitor after 40 steps in ten minutes. That is a brake, not a guarantee, so also set a spending limit at your AI service.

On your own computer, `npm run dev` in `web/` reads the same settings from `agent/ai.env`.

## Upkeep

Stellar archives contract data that nobody pays to keep.

- Run `scripts/extend-ttl.sh` after every new mandate, which starts with about 7 days, and again before the earliest expiry it printed.
- It covers the wallet, the verifier, their code, the mandates and the wallet's token balance.
- It needs `deployments/testnet.local.json`, the Stellar CLI and the agent's packages. It needs no owner authority and moves no wallet funds.

## Clean up

First withdraw what the wallet holds, from **Security** in the dashboard or with the owner's key. Then remove the demo accounts from the Stellar CLI. It asks before each one.

```bash
for name in rua-owner rua-agent rua-shop rua-cafe rua-stranger; do
  stellar keys rm "$name"
done
```

Without `rua-owner` you no longer control the wallets it owns. The next `scripts/start.sh` makes new accounts and a new wallet.
