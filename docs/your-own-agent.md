# Use RUA with your own agent

This page starts where `scripts/start.sh` ends. You have a wallet on testnet, a prover on your machine and an account for your agent. Next you write your own rules, open a mandate for them and pay from your own code.

Run every command from the top folder of the repo, unless it starts with `cd`.

## 1. Write your rules

```bash
# The demo shop, or any Stellar address
SHOP=$(sed -n 's/^MERCHANT_PUBLIC=//p' agent/.env)

zk/target/release/zkpay new-policy \
  --merchant "$SHOP" \
  --per-payment-limit 20000000 \
  --budget 100000000 \
  --task "research data" \
  --out mandates/research.json
```

It prints a commitment, 64 characters long. That is the only part that goes on chain.

- Amounts are in the token's smallest unit. `10000000` is 1 XLM or 1 USDC, so these rules allow 2 per payment and 10 in total.
- Repeat `--merchant` for each shop, up to 8.
- Keep the file. Nobody can turn the commitment back into rules, and your prover cannot make a proof without them.

## 2. Open a mandate

```bash
WALLET=$(sed -n 's/^WALLET_ID=//p' agent/.env)
COMMITMENT=$(zk/target/release/zkpay commitment --policy mandates/research.json)
NOW=$(date +%s)

stellar contract invoke --id "$WALLET" --source-account rua-owner \
  --network testnet --send=yes -- create_mandate \
  --agent "$(stellar keys address rua-agent)" --commitment "$COMMITMENT" \
  --valid_from $((NOW - 300)) --valid_until $((NOW + 7 * 86400))
```

It prints the number of the new mandate. The demo opened mandate 1, so yours is 2.

- If you moved ownership to your browser wallet, press **New mandate** in the dashboard instead.
- For a mandate longer than 7 days, run `scripts/extend-ttl.sh` once, so the network keeps its record.

## 3. Tell your prover

Open `prover.json`. Point the new number at your rules, and add it to the token your agent uses:

```json
{
  "mandates": { "1": "mandates/demo.json", "2": "mandates/research.json" },
  "tokens": [
    { "name": "demo-agent", "sha256": "keep this as it is", "mandates": [1, 2],
      "perMinute": 10, "refusals": { "max": 5, "windowMinutes": 60 }, "lockMinutes": 60 }
  ]
}
```

Leave the other lines as they are. The prover reads this file when it starts, so stop it and start it again after every change.

| Setting | What it does |
| --- | --- |
| `mandates` | The mandates this token may ask about |
| `perMinute` | How many requests it may make in a minute |
| `refusals`, `lockMinutes` | After `max` refusals within `windowMinutes`, the token is locked for `lockMinutes` |

## 4. Tell your agent

Set the mandate in `agent/.env`:

```bash
RUA_MANDATE_ID=2
```

Then list the sites it may pay in `agent/agent-policy.json`:

```json
{
  "maxAmountPerRequest": "20000000",
  "merchants": [
    { "origin": "http://localhost:4021", "payTo": ["G..."], "maxAmount": "20000000" }
  ]
}
```

`payTo` is the shop's address, the one from step 1. This is the agent's own check, in front of yours. A site that is not on the list gets nothing, even if your rules approve its address.

## 5. Pay

Start your prover and the demo shop in one terminal and leave them running:

```bash
scripts/start.sh --no-demo
```

Buy one item from a second terminal:

```bash
cd agent
npm run agent -- fetch http://localhost:4021/network
npm run agent -- status
```

Now do the same from your own code. Save this as `agent/my-agent.ts` and run `npx tsx my-agent.ts` in `agent/`:

```ts
import { payAndFetch } from "./src/agent.js";

const result = await payAndFetch("http://localhost:4021/network", console.log);

if (result.refused) {
  console.log("Not paid:", result.refused);
} else {
  console.log(result.status, result.body);
  console.log("Transaction:", result.paid?.hash);
}
```

| `payAndFetch` returns | What it holds |
| --- | --- |
| `status`, `body` | The shop's answer |
| `paid` | The transaction, the amount and who was paid |
| `receipt` | A receipt anyone can check against the ledger. [What is in it](receipts.md#receipt-schema-rua-receipt-v1) |
| `refused` | Why nothing was paid. No transaction was sent |

It throws an error when something is broken, such as a prover that is not running or a payment that did not confirm. Do not pay again until you have checked the ledger.

To hand this to a language model, see [`agent/src/ai.ts`](../agent/src/ai.ts). The model gets three tools: read the price list, read the wallet's public record, and buy an item. Everything else stays out of its reach.

## Use the wallet you made on the website

You signed in on the site and created a wallet there. This lets the demo agent on your computer pay from it. Run `scripts/start.sh` once before, so the tools, the agent and the demo shop are here.

1. Write the rules, as in step 1 above, but with `--out mandates/website.json`. Copy the commitment it prints.
2. Print your agent's address with `stellar keys address rua-agent`.
3. On the site, open **New mandate**. Paste the address and the commitment, choose the start and the end, and sign. This is mandate 1 of that wallet.
4. Change these lines. Your wallet ID starts with C, and the site shows it at the top.

   | File | Line | New value |
   | --- | --- | --- |
   | `prover.json` | `"wallet"` | Your wallet ID |
   | `prover.json` | `"mandates"`, number 1 | `mandates/website.json` |
   | `agent/.env` | `WALLET_ID` | Your wallet ID |
   | `agent/.env` | `RUA_MANDATE_ID` | `1` |
   | `agent/.env` | `TRUSTED_VERIFIERS` | `CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO`, the verifier that wallets from the site use |

5. Start the demo against it:

   ```bash
   scripts/demo.sh
   ```

The payments appear on the site under **Payments**. Use `scripts/demo.sh` from now on, not `scripts/start.sh`, which would deploy a new wallet and write these files again. With `DEMO_STEPS=0 scripts/demo.sh` the prover and the shop stay running for your own code.

## Change the rules later

You can give a mandate new rules at any time while it is open. Here you change mandate 2.

1. Write the new rules to a new file, as in step 1. It prints the new commitment.

   ```bash
   zk/target/release/zkpay new-policy \
     --merchant "$SHOP" \
     --per-payment-limit 30000000 \
     --budget 150000000 \
     --task "research data" \
     --out mandates/research-2.json
   ```

2. In `prover.json`, change the file of mandate 2 to `mandates/research-2.json`.
3. Put the new commitment on chain. If your browser wallet is the owner, open the mandate in the dashboard, paste the commitment and press **Replace policy**. If `rua-owner` is still the owner, run this:

   ```bash
   stellar contract invoke --id "$WALLET" --source-account rua-owner \
     --network testnet --send=yes -- replace_mandate_policy --id 2 \
     --commitment "$(zk/target/release/zkpay commitment --policy mandates/research-2.json)"
   ```

4. Stop your prover and start it again.

What the agent has spent so far still counts toward the new budget. Proofs made under the old rules stop working. If the new limit per payment is higher, raise `maxAmount` and `maxAmountPerRequest` in `agent/agent-policy.json` too.

## What your prover can answer

| Answer | What it means | What to do |
| --- | --- | --- |
| `403 refused` | The payment does not fit your rules. The agent is not told which one | Read the reason in `.run/logs/prover.log`, or connect the prover under **Alerts** in the dashboard |
| `409 mandate not active` | The mandate is paused, over or not started, or the wallet is paused | Check it in the dashboard |
| `423 locked` | Too many refusals | Wait, or restart the prover |
| `429 too many requests` | More requests than `perMinute` | Wait a minute |
| `401 unauthorized` | The token is not in `prover.json` | Check `PROVER_TOKEN` in `agent/.env` |
| `503 prover unavailable` | The rules file is missing or does not match the mandate | Check the number and the path in `prover.json` |

## Give a second agent its own access

Each mandate names one agent, so a second agent needs an account, a mandate and a token of its own.

```bash
stellar keys generate my-agent --network testnet --fund
TOKEN=$(openssl rand -hex 32)
printf %s "$TOKEN" | sha256sum
```

- Use `my-agent` in place of `rua-agent` in step 2.
- Add an entry with a new `name` to `tokens` in `prover.json`. Put the hash there and never the token.
- In that agent's `.env`, set `PROVER_TOKEN` to the token and `AGENT_SECRET` to the output of `stellar keys secret my-agent`.

## Run the agent on another machine

This keeps your rules out of reach even if the agent's machine is broken into.

1. Clone the repo there and run `cd agent && npm ci`.
2. Copy over `agent/.env` and `agent/agent-policy.json`. Keep `mandates/`, `prover.json` and `agent/owner.env` on your own machine.
3. The prover answers only on the machine it runs on. From the agent's machine, open a tunnel to it:

```bash
ssh -N -L 4030:127.0.0.1:4030 you@your-machine
```

`PROVER_URL` stays `http://127.0.0.1:4030`.

## Sell to RUA agents

[`agent/src/merchant.ts`](../agent/src/merchant.ts) is a working shop. Change `products` to what you sell: a path, a price, a description and a function that returns the data. Then set these in `agent/.env` and run `cd agent && npm run merchant`.

| Setting | What it is |
| --- | --- |
| `MERCHANT_PUBLIC` | The Stellar address you are paid at. For USDC it needs a USDC trustline |
| `TOKEN_ID` | The contract of the token you accept |
| `TRUSTED_WALLET_WASM_HASHES` | The wallet code you accept, as a wasm hash. Separate several with commas |
| `TRUSTED_VERIFIERS` | The verifier contracts you accept |

The shop serves only if all of this is true:

- The transaction succeeded, and it landed before the challenge ran out. A challenge lasts 10 minutes.
- It paid your exact price, in your token, to your address.
- It came from a wallet with code and a verifier that you trust.
- The caller knows the secret behind the payment.

The demo shop gives its address as `http://localhost` and its port. Change both places in the file before you put it online. An agent refuses a price that names another site than the one it asked.

The messages and every check are in [Payment challenge and receipts](receipts.md).
