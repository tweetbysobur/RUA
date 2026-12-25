<p align="center">
  <a href="https://rua.abdulsobur.xyz"><img src="web/public/og.jpg" width="100%" alt="RUA. Let your agent pay inside private limits. A traveller stands in front of a closed gate in gold dunes."></a>
</p>

# RUA

**A wallet your AI agent can pay from, inside limits only you can see.**

You choose which shops the agent may pay, how much per payment, how much in total and until when. Every payment must carry a zero-knowledge proof that it fits those rules. A smart contract on Stellar checks the proof before any money moves. Your shop list, your limit and your budget never go on the public ledger.

[Website](https://rua.abdulsobur.xyz) | [Live testnet wallet](https://rua.abdulsobur.xyz/?wallet=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS#/) | [Run it yourself](#run-it-yourself) | [Docs](docs/README.md)

> RUA runs on Stellar testnet, where money has no value. Do not use it with real funds.

## The problem

An AI agent that buys data or services needs money it can spend without asking you each time. The usual options each have a cost:

- **A normal wallet.** A bug, a hostile website or a tricked model can spend all of it.
- **A wallet with public spending limits.** The limits hold, but anyone can read them. Shops see your top price. Competitors see your approved suppliers and your budget.

RUA keeps the limits private and still enforces them on chain.

## Who it is for

| If you | RUA gives you |
| --- | --- |
| Run an AI agent that buys data, API calls or services | Limits that hold whatever the model decides, and a pause button |
| Give budgets to several agents or tasks | A separate mandate for each, with its own shops, limit, budget and end date |
| Sell an API | Payment before you serve, and certainty that the caller is the one who paid |
| Need to check a payment | A receipt you can compare with the ledger yourself, with no account |

## See it without installing anything

1. Open the [live testnet wallet](https://rua.abdulsobur.xyz/?wallet=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS#/). The page reads the balance, the mandate and the payments straight from the ledger.
2. Press **Check receipt** next to a payment. The page compares that payment with the ledger, line by line.
3. Look for the limit, the budget and the list of approved shops. They are not there.

| A mandate in the dashboard | The receipt of one payment |
| --- | --- |
| <img src="web/src/landing/img/mandate.jpg" alt="Mandate 1 in the dashboard: active, 0.6 XLM spent in 4 payments, and the agent's address."> | <img src="web/src/landing/img/receipt.jpg" alt="Receipt of a testnet payment: network, fee, transaction, ledger, mandate and the total spent so far."> |

Public testnet servers keep payment details for about 7 days. Older transactions stay on the explorer, linked under [On testnet](#on-testnet).

## How it works

Four parts take part in a payment: your agent, a shop, your prover and the wallet contract. Your prover is a small program on your own machine. It holds your rules and makes the proofs.

1. **You write the rules.** They stay in a file with you. The chain gets only a commitment, a fingerprint that does not reveal them.
2. **You open a mandate.** One transaction names the agent, the commitment, and a start and end time.
3. **The agent finds something to buy.** The shop answers with a price, using [x402](https://www.x402.org), a standard for payments over HTTP.
4. **Your prover checks the payment against your rules.** If it fits, the agent gets a proof. If it does not, the agent is told only that it was refused.
5. **The contract checks the proof** against its own record of what the mandate has spent, then pays the shop. Each proof works once.
6. **The shop checks the ledger**, then sends the data and a receipt.

```mermaid
%%{init: {"theme": "base", "sequence": {"noteMargin": 22}, "themeVariables": {"actorBkg": "#a06b00", "actorBorder": "#a06b00", "actorTextColor": "#ffffff", "actorLineColor": "#b5841a", "signalColor": "#a06b00", "signalTextColor": "#a06b00", "noteBkgColor": "#fbf3dc", "noteBorderColor": "#b5841a", "noteTextColor": "#16140f", "sequenceNumberColor": "#ffffff"}}}%%
sequenceDiagram
  autonumber
  participant A as Your agent
  participant S as Shop
  participant P as Your prover
  participant W as RUA wallet on Stellar
  A->>S: Ask for the data
  S-->>A: Price and a one-time challenge
  A->>P: Which shop, how much, which mandate
  Note over P: Checks your private rules
  P-->>A: A proof, or "refused"
  A->>W: Pay, with the proof
  Note over W: Checks the proof, the mandate<br/>and what is already spent
  W->>S: Money moves on the ledger
  A->>S: Transaction and the payment's secret
  Note over S: Checks the ledger and the secret
  S-->>A: The data and a receipt
```

An AI model can drive the agent. It only picks what to buy. It never sees a key, a proof or your rules, and nothing it says can raise a limit.

### What is public and what is private

| Anyone can see | Only you and your prover can see |
| --- | --- |
| Each payment: shop, amount and time | The list of approved shops |
| The agent's address | The limit per payment |
| The mandate's start, end and status | The total budget |
| What the mandate has spent so far | What the task is |

### What stops a bad payment

| What goes wrong | What happens |
| --- | --- |
| The agent or its AI model tries to spend too much | Your prover refuses. Without a proof, no payment can pass |
| It picks a shop you did not approve | Your prover refuses |
| A website the agent does not know asks for money | The agent stops before it asks for a proof |
| Someone sends an old proof again | The contract rejects it. A proof fits one payment, under one mandate, in one wallet |
| Someone copies a public transaction hash to get the data | The shop refuses. Only the payer knows the secret behind the payment |
| The agent's key leaks | The key alone cannot pay. Each payment also needs a proof from your prover |
| The network fee jumps | The agent stops above 1 XLM, or above the cap you set |
| You want it to stop | Pause or revoke one mandate, pause the whole wallet, or withdraw the money |
| You lose your owner key | A recovery address you set earlier can take over after a delay |

The threat model is in [Security design](docs/security.md). The test behind each rule is in [Testing](docs/testing.md).

## Run it yourself

One script deploys your own wallet on testnet and runs the whole story: two payments that pass and four attempts that are refused. It costs nothing. Stellar's test faucet funds the accounts.

### 1. Get the tools

You need macOS or Linux. On Windows, use [WSL](https://learn.microsoft.com/windows/wsl/install).

| Tool | Version | How to get it |
| --- | --- | --- |
| Rust | 1.93 or later | [rustup.rs](https://rustup.rs), then `rustup target add wasm32v1-none` |
| Node.js | 22.12 or later | [nodejs.org](https://nodejs.org) |
| Stellar CLI | 30 or later | `brew install stellar-cli`, or the [install page](https://developers.stellar.org/docs/tools/cli/install-cli) |
| C compiler | any | macOS: `xcode-select --install`. Ubuntu: `sudo apt install build-essential` |
| curl and coreutils | any | Most Linux systems have both. macOS: `brew install coreutils` |

### 2. Start it

```bash
git clone https://github.com/tweetbysobur/RUA.git
cd RUA
scripts/start.sh
```

The script checks your tools first and says how to get anything that is missing. It stops if a setting points anywhere but testnet. The first run took under five minutes on a clean Linux machine, about half of it building. Later runs reuse your wallet and go straight to the demo.

This is what you see, shortened from a real run:

```text
== buy live network snapshot from approved shop (0.1 XLM)
agent: proof ready for payment #0 of mandate 1, sending pay() to the wallet contract
agent: paid on chain, tx ab9b309ceebe...

== someone copies that payment's tx hash from the ledger and tries to use it
observer presented tx ab9b309ceebe...: merchant answered 402

== try a 6 XLM report: above the mandate's private 5 XLM limit
agent: the owner's policy refused this payment. No transaction sent.
```

### 3. Open your dashboard

The script ends by printing one command with your own values filled in. It looks like this:

```bash
cd web && npm install && VITE_WALLET_ID=C... \
  VITE_TRUSTED_VERIFIERS=C... \
  VITE_TRUSTED_WALLET_WASM_HASHES=... npm run dev
```

Copy it, run it from the top folder of the repo and open http://localhost:5173.

You see your wallet, its mandate and its payments, and you can check each receipt. To pause, withdraw or create mandates here, first [move ownership to your browser wallet](docs/operations.md#manage-it-from-the-dashboard).

### Options

| Command | What it does |
| --- | --- |
| `scripts/start.sh --ai` | An AI model gets a task and decides what to buy |
| `scripts/start.sh --usdc` | The same demo in Circle's testnet USDC |
| `scripts/start.sh --no-demo` | Starts your prover and two demo shops and keeps them running |
| `scripts/start.sh --fresh` | Deploys a new wallet even if you have one |

Ctrl+C stops only what that run started.

### Let an AI model do the shopping

```bash
cp agent/ai.env.example agent/ai.env   # then add your model's address, name and API key
scripts/start.sh --ai
```

The task needs three items and your rules cover two. The model asks for the third, is refused, and answers with what it could get. Any service with OpenAI-style chat completions and tool calls works.

To give it your own task, keep the services running with `scripts/start.sh --no-demo` and use a second terminal:

```bash
cd agent && npm run ai -- "What is the latest testnet ledger number?"
```

### Files it creates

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

The Stellar CLI keeps the account keys in its own folder, outside this repo. The names start with `rua-`.

The files in [`keys/`](keys/README.md) are different. They are public parts of the proof system and hold no private key.

### If something goes wrong

| You see | Do this |
| --- | --- |
| `missing ...` or `... is too old` | Get the tool it names, then run the script again |
| ``linker `cc` not found`` | Install a C compiler, from the table above |
| `port 4021 is taken by something ...` | Stop the program on that port, or your other RUA run. RUA uses 4021, 4022 and 4030 |
| `cannot reach RPC`, or an error from the test faucet | Wait a minute and run it again. It keeps the accounts it already made |
| `the testnet exchange did not sell USDC` | Get some from the faucet it names, or run without `--usdc` |
| `policy prover answered 423: locked` | Five refusals in an hour lock the agent out for an hour. Restart your prover to clear it |
| `settings.dotenv_parent_resolution is not set` | A notice from the Stellar CLI. You can ignore it |

## Use it with your own agent

[Use RUA with your own agent](docs/your-own-agent.md) walks through it: write your rules, open a mandate, tell your prover, then pay from your code.

```ts
import { payAndFetch } from "./src/agent.js";

const result = await payAndFetch("http://localhost:4021/network", console.log);
if (result.refused) console.log("Not paid:", result.refused);
else console.log(result.status, result.body);
```

Keep `scripts/start.sh --no-demo` running, save this in `agent/` and run it with `npx tsx`. The same page shows how a shop can accept RUA payments.

## On testnet

Every contract and transaction links to the public ledger, so you can check it yourself. The site opens this wallet, deployed on 24 December 2026. Mandate 1 runs until 22 February 2027.

| What | On the ledger |
| --- | --- |
| Wallet | [`CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS`](https://stellar.expert/explorer/testnet/contract/CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS) |
| Verifier | [`CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO`](https://stellar.expert/explorer/testnet/contract/CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO) |
| Payment #0, 0.1 XLM | [`ab9b309c...3ee84c3b`](https://stellar.expert/explorer/testnet/tx/ab9b309ceebe514104e9fdb5110c88277465006bdabef94c50c04af83ee84c3b) |
| Payment #1, 0.2 XLM | [`d2b6dce6...2c605810`](https://stellar.expert/explorer/testnet/tx/d2b6dce6cb50efb34accfcaa3b0d0f31522de745eb34c5b7525e60c72c605810) |
| Payment #2, 0.1 XLM, chosen by an AI model | [`81d58827...d36f6c8b`](https://stellar.expert/explorer/testnet/tx/81d58827d36c36e0116be05c00b5780c6f88b972bedb086724b6cd08d36f6c8b) |
| Payment #3, 0.2 XLM, chosen by an AI model | [`51564d5f...8a75bdd3`](https://stellar.expert/explorer/testnet/tx/51564d5f7127c1dd0b6beab803d76c74888d25726e56232326c2ab498a75bdd3) |
| Owner pauses all payments | [`2bc4365d...ebc6e44a`](https://stellar.expert/explorer/testnet/tx/2bc4365dae334f59f5acdb8c8ce6540a7779250aee1556bd7774b0b7ebc6e44a) |
| Owner resumes them | [`07252423...1d477691`](https://stellar.expert/explorer/testnet/tx/072524232d7f9cc6664e4afca05d5cc638d2db92f28f7a64e3d940e61d477691) |
| Owner creates mandate 2 | [`c29459c7...5114ce86`](https://stellar.expert/explorer/testnet/tx/c29459c73d29728e4c51e0613ad61861e2430c42bba81739aad88d805114ce86) |
| Owner revokes it | [`83b41e8d...b704a50c`](https://stellar.expert/explorer/testnet/tx/83b41e8d204ab7f2bdebb7ffaad7cba6c97497b7835c3006919fd2fcb704a50c) |
| Owner withdraws 1 XLM | [`412b91d3...e7ab30eb`](https://stellar.expert/explorer/testnet/tx/412b91d3cfe4f49cc2a98f17610f24e04ca22c39b679c34a885d9735e7ab30eb) |
| Wallet code, wasm hash | `0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb` |
| Verifier code, wasm hash | `8ba5c89c9602f5aac8eeb1b247d68723cabd2c295ec9f24afab17766a8c20e5f` |
| Mandate 1, commitment | `260efb63475f24f34f773e30e7f081d39968e266dd08360a4ef541612c6d52d6` |

- **The AI run.** A model (GLM-5.3) got a task and the shop's price list. It asked for the 6 XLM report first and the prover refused, because the private limit is 5 XLM. It then bought the two items it could, and its answer said what it could not get.
- **The refusals.** The shop refused the copied hash of payment #0. The prover refused the 6 XLM item and a shop outside the mandate. The agent refused a site outside its own list. None of them sent a transaction.
- **The owner's actions** went through the dashboard. A script with the owner's testnet key signed them in place of a browser wallet.

<details>
<summary><b>The same code in testnet USDC, 25 December 2026: 32 of 32 checks passed</b></summary>

The `testnet acceptance` workflow ran with its asset set to USDC, so the wallet held Circle's testnet USDC. It ran the demo and the whole mandate lifecycle.

| What | On the ledger |
| --- | --- |
| Wallet | [`CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP`](https://stellar.expert/explorer/testnet/contract/CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP) |
| Asset contract | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Payment #0, 0.1 USDC | [`80c1310d...eb06c964`](https://stellar.expert/explorer/testnet/tx/80c1310d20c5e157f4bb4ceb20b810f10edbba3e48f051035b5e98e7eb06c964) |
| Payment #1, 0.2 USDC | [`2f1c04d8...895bb1a4`](https://stellar.expert/explorer/testnet/tx/2f1c04d823f9e46926e71598ffcf882de19f8f6984a4798b9aa6db59895bb1a4) |

[Open this wallet in the dashboard](https://rua.abdulsobur.xyz/?wallet=CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP#/). Its keys were not kept, so it is a record to read and verify.

</details>

<details>
<summary><b>The full mandate lifecycle, 22 December 2026: 32 of 32 checks passed over 30 transactions</b></summary>

The `testnet acceptance` workflow deployed the same contract code from commit 4858488 and used real transactions for every step.

| What | On the ledger |
| --- | --- |
| Wallet | [`CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW`](https://stellar.expert/explorer/testnet/contract/CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW) |
| Verifier | [`CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA`](https://stellar.expert/explorer/testnet/contract/CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA) |
| Payment #0, 0.1 XLM | [`f9a8d3f2...ece47645`](https://stellar.expert/explorer/testnet/tx/f9a8d3f2d996e86cdf052ec36523e27de6d4defa6a9bde729663686cece47645) |
| Payment #1, 0.2 XLM | [`f39e4fa0...db61a084`](https://stellar.expert/explorer/testnet/tx/f39e4fa0894a17f0a3ba86e77e99b735ace817c5c271efb6843da1a0db61a084) |
| A mandate reaches its 0.3 XLM budget. The next payment cannot be proven | [`8be8618f...797841bb`](https://stellar.expert/explorer/testnet/tx/8be8618fa2ce9a720ad667f33fced3c3ab00a8f9a20ae104107da1f9797841bb) |
| Owner pauses the wallet. Payments are refused until it resumes | [`45ff1bbe...c76acaca`](https://stellar.expert/explorer/testnet/tx/45ff1bbec64b770dee8c9081106ea39cfe3aecc7e970669d22e9998ec76acaca) |
| Owner revokes a mandate. Payments under it are refused | [`6db4e1f5...537eadbc`](https://stellar.expert/explorer/testnet/tx/6db4e1f589c2167e405e017805342a7e3a655054bc33292b3267bf35537eadbc) |
| Payment inside a 90 second window. Later ones are refused | [`e80f97c1...2ab917f6`](https://stellar.expert/explorer/testnet/tx/e80f97c1f312e9b7c2e79a3e624357d458a07bb493bfa483da9343f72ab917f6) |
| Owner replaces the rules. Proofs under the old ones are rejected | [`3b400344...9938f0d7`](https://stellar.expert/explorer/testnet/tx/3b4003447a1d802bc773a91fa45f47ca37c3869de1acd15ee36e692c9938f0d7) |
| Payment the shop serves only to its payer | [`3f2516d1...e17f3440`](https://stellar.expert/explorer/testnet/tx/3f2516d1d53daad43d0507a10fffe88e1670bb46c8533bee22a1a26be17f3440) |
| Recovery finishes only after its 10 minute delay | [`9e4e39f9...de694fb8`](https://stellar.expert/explorer/testnet/tx/9e4e39f990abf2a075fb304ace5e04813d0c6b4b108d1504fb24ded1de694fb8) |

The keys of this wallet were not kept, so it is a record to read and verify.

</details>

## Inside the repo

| Path | What it is | Built with |
| --- | --- | --- |
| [`zk/`](zk) | The circuit that proves a payment fits the rules, and `zkpay`, the command line tool that writes rules and makes proofs | Rust, arkworks, Groth16 on BN254 |
| [`contracts/`](contracts) | The wallet contract (mandates, payments, pause, withdraw, recovery) and the verifier that checks proofs | Rust, Soroban, Stellar's built-in BN254 functions |
| [`agent/`](agent) | The agent that pays, the AI shopper, your prover, a demo shop that sells live testnet data, and receipts | TypeScript, Stellar SDK, x402 v2 messages |
| [`web/`](web) | The website and the owner's dashboard | TypeScript, Vite, Stellar Wallets Kit |
| [`keys/`](keys/README.md) | Public proving and verification keys. No private keys | |
| [`scripts/`](scripts) | `start.sh` and the scripts it uses, and `extend-ttl.sh` to keep your contracts live | Bash |
| [`docs/`](docs/README.md) | Architecture, protocol, circuit, security, testing and operations | |

The circuit has 2,474 constraints. A proof takes about a third of a second, and a payment costs about 0.003 XLM in network fees.

## Tests

```bash
cargo test --release --locked --manifest-path zk/Cargo.toml
cargo test --release --locked --manifest-path contracts/Cargo.toml
(cd agent && npm ci && npm test)
(cd web && npm ci && npm test)
scripts/test-start.sh
```

That is 121 tests: the circuit and its keys, the contracts with real proofs, the agent with its prover, shop and receipts, the dashboard's rules, and the start script. CI runs them on every push, with format and lint checks, builds, and a check of the public keys. [Testing](docs/testing.md) lists what each one shows.

## Limits

- **Testnet only.** Do not use RUA with real money.
- **The key setup was not independent.** Both contributions came from the builder, so these keys suit testnet only. [`keys/README.md`](keys/README.md) explains it.
- **An agent can guess.** It never sees your rules, but it can learn something by trying many payments. Your prover locks it out after too many refusals. That slows guessing and does not end it.
- **Spending is public.** Anyone can see each payment and how much a mandate has spent.
- **The prover token is a key.** Whoever holds it can ask for proofs, though only for payments the mandate allows. Change it when you change the agent.
- **One owner key.** Recovery covers a lost key and does not cover a stolen one. If the owner key and the recovery key are both lost, the funds are stuck.
- **The demo runs on one machine.** The owner and the agent are separate programs with separate files. For real separation, run them on different machines.
- **Shops need RUA's x402 scheme.** The messages follow x402 v2, but the scheme is `rua-zk`. A shop that takes only other schemes will not work.
- **Contracts need upkeep.** Stellar archives contract data that nobody extends. `start.sh` pays for 30 days. After that, run `scripts/extend-ttl.sh`.
- **History is short.** The dashboard reads the last 7 days or so of events, which is what public servers keep. Alerts inform you and never stop a payment.
- **Sizes.** Up to 8 shops per mandate. Amounts up to 2^64 - 1 in the token's smallest unit.

## Contributing

Found a bug or have a question? Open an issue. Sending a change? Run the tests first.

Never put a secret key, a token, an `.env` file or a policy file in an issue or a pull request.

## License

Apache License 2.0. See [LICENSE](LICENSE).
