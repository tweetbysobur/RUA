<p align="center">
  <a href="https://rua.abdulsobur.xyz"><img src="web/public/og.jpg" width="100%" alt="RUA. Let your agent pay inside private limits. A traveller stands in front of a closed gate in gold dunes."></a>
</p>

# RUA

**RUA is a privacy-preserving financial authority protocol built on Stellar. It enables autonomous AI agents to make payments without giving them unrestricted access to an owner's funds.**

You create financial mandates, control what each agent spends, set budgets, approve merchants, and verify payments through cryptographic enforcement. You keep ownership and control of your funds.

**In plain words:** RUA is a wallet that your AI agent can pay from. You put money in and set the limits. Your agent then pays for what it needs, without asking you each time. Every payment must carry a zero-knowledge proof that it fits your limits. A smart contract on Stellar checks the proof before any money moves. No valid proof, no payment.

- **Website:** https://rua.abdulsobur.xyz
- **Docs:** https://rua.abdulsobur.xyz/docs/
- **New here?** [Take the tour](https://rua.abdulsobur.xyz/?wallet=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS#/guide/tour). Eight short stops on a real wallet, with no account
- **See it live:** [open a real wallet on the test network](https://rua.abdulsobur.xyz/?wallet=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS#/)
- **Code:** https://github.com/tweetbysobur/RUA
- **Talk to us:** [X](https://x.com/tweetbysobur), [Telegram](https://t.me/tweetbysobur) or [email](mailto:tweetbysobur@gmail.com)

> RUA runs on Stellar testnet. This is a test network, and its money has no value. Do not use RUA with real money.

**On this page**

1. [What RUA is](#what-rua-is)
2. [How we got the idea](#how-we-got-the-idea)
3. [How RUA solves it](#how-rua-solves-it)
4. [Our guiding principles](#our-guiding-principles)
5. [Who it is for](#who-it-is-for)
6. [How to use it](#how-to-use-it)
7. [Words to know](#words-to-know)
8. [Real payments you can check](#real-payments-you-can-check)
9. [Good to know](#good-to-know)
10. [For developers](#for-developers)
11. [Contact the team](#contact-the-team)

## What RUA is

RUA is a financial authority protocol for AI agents. This page says it in plain words. [What RUA is](docs/overview.md) has the full definition.

An AI agent is a program that does a job for you by itself. You tell it what you want, and it works out the steps.

Some steps cost money. The agent may need to buy data, a report or an online service. So it needs a wallet.

RUA gives it one, with limits. Before the agent starts, you set three rules:

1. **Which shops it can pay.** A shop is any website or service that sells to your agent.
2. **The most it can pay at one time.**
3. **The most it can spend in total.**

You also choose the day it must stop.

Then the agent works alone. RUA checks every payment before any money moves. If a payment fits your rules, it goes through. If it does not, nothing is paid.

### What is in it

All of this works today, on Stellar testnet.

| Part | What it does |
| --- | --- |
| **The wallet** | A smart contract that holds your money. It pays only with a valid proof |
| **The proof system** | Shows that a payment fits your rules, without showing the rules |
| **The AI shopper** | An AI model that you ask a question. It buys what it needs from our demo shop, and your rules decide what it may pay |
| **The dashboard** | Where you make a wallet, add money, set rules, start and stop agents, and read alerts |
| **Receipts** | One page for each payment. Anyone can compare it with the public ledger |
| **The agent kit** | One script and a small set of code to run your own agent, your own rules and your own shop |

## How we got the idea

AI agents are starting to do real work for people. Some of that work costs money.

Paying is now easy for a program. With a standard called [x402](https://www.x402.org), a website can say "this costs 0.1". The program pays and gets what it asked for. There is no sign-up, no card and no form.

So we asked a simple question: **how do you give an agent money without giving it all your money?**

We looked at the usual ways. Each one has a problem.

| The usual way | The problem |
| --- | --- |
| Give the agent your own wallet | It can spend everything. An AI can make a mistake, and a bad website can trick it |
| Say yes to every payment yourself | It is safe, but you have to sit there. The agent no longer saves you time |
| Put spending limits on a blockchain | The limits work, but a blockchain is public. A shop can see the most you would pay and ask for that much. Other businesses can see which shops you approved and how much you plan to spend |

The third way is close. What is missing is privacy. You need limits that always work, and that nobody else can read.

That is what we built.

## How RUA solves it

RUA keeps your rules and your money in two different places.

- **Your rules stay with you.** A small program in your browser, or on your computer, knows them. We call it the **prover**.
- **Your money sits in a smart contract.** This is a program on the Stellar network that holds the money and pays it out. Nobody can change its code, and that includes us.

This is what happens when your agent wants to buy something:

1. The shop tells the agent the price.
2. The agent asks your prover. The prover checks the shop and the price against your rules.
3. If the payment fits, the prover makes a **proof**. A proof is a small piece of data that says "this payment fits the rules". It does not say what the rules are.
4. The agent sends the payment and the proof to the smart contract. The contract checks the proof, then pays the shop.
5. The shop sees the payment and sends the data, with a receipt.

If a payment breaks a rule, your prover says no and makes no proof. Without a proof, the contract does not pay. This is true whatever the agent wants, and whoever tricked it.

Here is the same thing as a picture:

```mermaid
%%{init: {"theme": "base", "sequence": {"noteMargin": 22}, "themeVariables": {"actorBkg": "#a06b00", "actorBorder": "#a06b00", "actorTextColor": "#ffffff", "actorLineColor": "#b5841a", "signalColor": "#a06b00", "signalTextColor": "#a06b00", "noteBkgColor": "#fbf3dc", "noteBorderColor": "#b5841a", "noteTextColor": "#16140f", "sequenceNumberColor": "#ffffff"}}}%%
sequenceDiagram
  autonumber
  participant A as Your agent
  participant S as Shop
  participant P as Your prover
  participant W as Smart contract
  A->>S: I want this data
  S-->>A: It costs 0.1 XLM
  A->>P: Can I pay this shop 0.1 XLM?
  Note over P: Checks your private rules
  P-->>A: Yes. Here is the proof
  A->>W: Pay the shop. Here is the proof
  Note over W: Checks the proof
  W->>S: 0.1 XLM
  A->>S: I paid
  Note over S: Checks the payment
  S-->>A: Here is the data and a receipt
```

Making a proof takes about a second. The network fee for a payment is about 0.003 XLM. XLM is the coin of the Stellar network.

### A real example

This is our own demo on the test network. The rules were: two approved shops, up to 5 XLM for each payment, up to 12 XLM in total.

| What was tried | What happened |
| --- | --- |
| The agent buys network data for 0.1 XLM | Paid |
| The agent buys fee data for 0.2 XLM | Paid |
| The agent asks for a report that costs 6 XLM | Refused. It is more than 5 XLM |
| The agent asks to pay a shop that is not approved | Refused |
| The agent asks for data from a website it does not know | Refused |
| Someone else copies the first payment to get the same data | Refused by the shop |

No money moved for the refused ones.

### What other people can see

| Everyone can see | Only you can see |
| --- | --- |
| Each payment: the shop, the amount and the time | The full list of shops you approved |
| The address of your agent | The most it can pay at one time |
| When it can start and when it must stop | The most it can spend in total |
| How much it has spent so far | What the job is |

### What if something goes wrong?

| If this happens | This is what RUA does |
| --- | --- |
| The AI makes a mistake, or someone tricks it | The payment still has to fit your rules |
| Someone steals the agent's key | The key alone cannot pay. Every payment also needs a proof from your prover |
| Someone uses an old proof again | The contract refuses it. A proof works one time |
| Someone copies a payment to get the data for free | The shop refuses. Only your agent has the secret of that payment |
| You want to stop | You can pause one agent, pause all of them, or take your money out |
| You lose your own key | A second address can take over after a waiting time, if you set one before |

## Our guiding principles

Six rules guide every part of RUA. For each one you can see where the product keeps it.

| We believe | How RUA keeps it | See it yourself |
| --- | --- | --- |
| **The contract decides, not the AI** | The AI only names what it wants to buy. The contract pays only with a valid proof | Ask for the 6 XLM report in [step 3](#step-3-start-an-agent-in-your-browser) |
| **Your rules are your business** | The rules never go on the ledger or to our website. Only a code made from them does | Open mandate 1 in the [live wallet](https://rua.abdulsobur.xyz/?wallet=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS#/mandates/1) |
| **When in doubt, do not pay** | If something is missing, late or unclear, no money moves | [What stops a payment](docs/security.md) |
| **You stay the owner** | Only your key can change the rules or take the money out. We have no key to your wallet | [The wallet contract](contracts/wallet/src/lib.rs) |
| **Do not trust us, check** | Every payment is on the public ledger, and every receipt can be compared with it | Press **Check** next to any payment |
| **Say only what is true** | The dashboard shows figures from the ledger, never made-up ones. We write down the limits too | [Good to know](#good-to-know) |

## Who it is for

- **People who use AI agents.** Your agent can buy data, reports or online services while you do something else. It can never spend more than you allowed.
- **Teams with many agents.** Give each agent its own shops, its own budget and its own end date. Stop one, and the others keep working.
- **Businesses that keep their plans private.** You get strong limits without showing your budget or your list of approved shops.
- **People who sell data or an online service.** You get paid before you send anything, and you know that the one who asks is the one who paid.
- **Anyone who needs to check a payment.** Every payment has a receipt. You can compare it with the public record yourself, without an account.

## How to use it

There are two ways to run RUA. Both use the same rules, the same proof and the same smart contract.

| | In your browser | On your computer |
| --- | --- | --- |
| **You need** | A web browser and a Stellar wallet | A Mac or Linux computer, and a terminal |
| **You do** | [Steps 1 to 3](#step-1-look-at-a-live-wallet). Click. You sign three times to set up, and never for a purchase | [Steps 4 to 7](#step-4-run-an-agent-on-your-computer). Run one script |
| **Who chooses what to buy** | You, or an AI model | An AI model, or your own code |
| **Shops** | Our demo shop | Any shop that supports RUA |
| **Where the rules are** | In your browser | In a file on your computer |

Start in the browser. Move to your computer when you want your own agent or your own shops.

**The dashboard shows you the way.** Press **Take the tour** on the sign in page or on Overview, and it walks you through every main page. Then open **How to use it**, at the bottom left of the menu, above your account. It has these same steps for both ways, with links to the right pages, and it ticks off what you have done.

### Step 1. Look at a live wallet

You only need a web browser.

1. Open the [live wallet](https://rua.abdulsobur.xyz/?wallet=CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS#/). You see the money in it, the open mandates and the last payments. A **mandate** is the permission you give to one agent.
2. Click mandate 1. You see when it ends and how much the agent has spent. Under **Private rules** you see only a code, the **policy commitment**. The budget, the limit and the shops are not there, because only the owner has them.
3. Go back and press **Check** next to a payment. The page compares that payment with the public record, line by line.

| A mandate | A receipt |
| --- | --- |
| <img src="web/src/landing/img/mandate.jpg" alt="Mandate 1 in the dashboard: active, 0.9 XLM spent in 6 payments, and the agent's address."> | <img src="web/src/landing/img/receipt.jpg" alt="Receipt of a testnet payment: network, fee, transaction, ledger, mandate and the total spent so far."> |

The servers of the test network keep payment details for about 7 days. If the list is empty, use the links in [Real payments you can check](#real-payments-you-can-check).

### Step 2. Sign in and make your own wallet

There is no email and no password. Your browser wallet is your account.

1. Get a wallet for Stellar. [Varial](https://varialwallet.com), which used to be called Freighter, is a browser extension. Switch it to Testnet. [Albedo](https://albedo.link) needs no extension. It opens a small window each time it asks you to sign, so allow pop-ups for our site.
2. Open [rua.abdulsobur.xyz](https://rua.abdulsobur.xyz) and press **Sign in**, then **Connect wallet**. Choose your wallet.
3. Press **Create my wallet**, then **Confirm in wallet**, and sign. If your account is new, it gets free testnet XLM first.
4. Under **Add money**, enter any amount you like. Press **Add money**, then **Confirm in wallet**, and sign. You see your new balance as soon as the network confirms it. It is also at the top of every page.

You are the owner of this wallet, and only you can change it. When you sign in again, on any computer, it opens by itself.

### Step 3. Start an agent in your browser

1. Press **Set the rules**. Choose the most your agent may pay at once, the most in total, and how many days it may work. You can set any amount. The total must be at least as much as one payment. The shop is our demo shop, and the form shows its prices: 0.1, 0.2 and 6 XLM.
2. Press **Start my agent**, then **Confirm in wallet**, and sign once.
3. The **AI shopper** page opens. Ask: *What is the latest ledger number?* An AI model reads the price list and picks the **Network snapshot**. Your agent asks the shop, makes the proof and pays 0.1 XLM. Then you get the answer. You do not sign, because your rules already allow it.
4. Now ask: *What does the full network report say?* The report costs 6 XLM. If that is over the limit you set, it is refused and no money moves for it. The model may buy a cheaper item instead. If your rules and your balance allow 6 XLM, your agent buys it.
5. Open **Payments** and press **Check** next to your payment. The page compares it with the public ledger.

<img src="web/src/landing/img/shopper.jpg" width="620" alt="A real conversation in the AI shopper: a network snapshot bought for 0.1 XLM, fee prices bought for 0.2 XLM, and the full report refused because it is over the limit for one payment.">

**Want to choose yourself?** Press **Price list**, then **Buy** next to an item. The rules and the proof are the same, only without the AI model.

**What the AI model sees.** Your question, the price list, what was bought or refused, and what anyone can read about your wallet on the ledger: its balance, mandates and payments. So you can also ask *What is my latest mandate?* It never sees your rules or a key. It can be wrong, so RUA checks every purchase, whatever the model asks for.

The agent, your rules and the prover all run inside your browser. Your rules never reach our website or the ledger. They are saved in this browser only, so open the site in the same browser next time.

You can stop here. The next steps are the second way: the agent runs on your own computer, with an AI model or with your own code.

### Step 4. Run an agent on your computer

It is free, because Stellar testnet gives you free XLM. You need a Mac or a Linux computer. On Windows, use [WSL](https://learn.microsoft.com/windows/wsl/install).

**First, get these tools:**

| Tool | Version | How to get it |
| --- | --- | --- |
| Rust | 1.93 or newer | [rustup.rs](https://rustup.rs), then run `rustup target add wasm32v1-none` |
| Node.js | 22.12 or newer | [nodejs.org](https://nodejs.org) |
| Stellar CLI | 30 or newer | `brew install stellar-cli`, or the [install page](https://developers.stellar.org/docs/tools/cli/install-cli) |
| C compiler | any | Mac: `xcode-select --install`. Ubuntu: `sudo apt install build-essential` |
| curl and coreutils | any | Most Linux computers have both. Mac: `brew install coreutils` |

**Then run this:**

```bash
git clone https://github.com/tweetbysobur/RUA.git
cd RUA
scripts/start.sh
```

This does everything for you. It checks your tools, makes a second wallet for the demo, puts free XLM in it, and sends a demo agent to shop. You will see the agent pay two times and get refused when it breaks a rule. The first run took about 5 minutes on a clean Linux computer. After that it uses the same wallet again.

You will see lines like these:

```text
== buy live network snapshot from approved shop (0.1 XLM)
agent: proof ready for payment #0 of mandate 1, sending pay() to the wallet contract
agent: paid on chain, tx ab9b309ceebe...

== try a 6 XLM report: above the mandate's private 5 XLM limit
agent: the owner's policy refused this payment. No transaction sent.
```

**Now open your dashboard.** At the end, the script prints one command for you. It looks like this:

```bash
cd web && npm install && VITE_WALLET_ID=C... \
  VITE_TRUSTED_VERIFIERS=C... \
  VITE_TRUSTED_WALLET_WASM_HASHES=... npm run dev
```

Copy yours, run it from the RUA folder, and open http://localhost:5173. You see the same pages as in step 1, now with the wallet of the demo.

**Which wallet do you want to use?**

- To let the agent pay from the wallet you made in step 2, follow [this short guide](docs/your-own-agent.md#use-the-wallet-you-made-on-the-website).
- To control the demo wallet with the buttons, [make your browser wallet its owner](docs/operations.md#manage-it-from-the-dashboard).

Do you want to pay with digital dollars? `scripts/start.sh --usdc` does the same with test USDC. [See all the options](docs/demo-runbook.md).

### Step 5. Stay in control

Open your wallet in the dashboard and sign in. As the owner you can do all of this:

| What you want to do | Go to | Press |
| --- | --- | --- |
| Stop all payments now | Overview | **Pause all agent payments** |
| Start them again | Overview | **Resume agent payments** |
| Pause one agent's permission | Mandates, then the mandate | **Pause mandate** |
| End one agent's permission for good | Mandates, then the mandate | **Revoke** |
| Give an agent more or less time | Mandates, then the mandate | **Change end time** |
| Change an agent's rules | Mandates, then the mandate | **Replace policy**. [How to write new rules](docs/your-own-agent.md#change-the-rules-later) |
| Send your agent shopping | AI shopper | Ask a question, or **Price list** and **Buy** |
| Let a new agent pay | Mandates | **New mandate**. [How to write its rules](docs/your-own-agent.md#1-write-your-rules) |
| Put money in | Overview | **Add money** |
| Take your money out | Security | **Withdraw to my wallet** |
| Give the wallet to a new owner | Security | **Propose new owner**. The new owner signs in, opens this wallet and presses **Accept ownership** |
| Prepare for a lost key | Security | **Set recovery** |
| Take over after a lost key | Security, signed in as the recovery address | **Start recovery**, wait for the delay, then **Finish recovery** |
| See what your agent bought | Payments, or the page of a mandate or an agent | **Check** opens the receipt |
| See where the money went | Spending | |
| See warnings about strange payments | Alerts | **All clear** means nothing to do. **I have checked this** sets a warning aside |

Each button first shows you what will happen. Then you press **Confirm in wallet**, and your browser wallet asks you to sign. Nothing changes before you sign.

### Step 6. Let an AI model do the shopping

This is the AI shopper on your own computer. For the one in your browser, see [step 3](#step-3-start-an-agent-in-your-browser).

You need an API key for an AI model. Any service that works like OpenAI chat and supports tool calls is fine.

First make your settings file. Then open `agent/ai.env` and write your model's address, name and API key in it:

```bash
cp agent/ai.env.example agent/ai.env
```

Then start:

```bash
scripts/start.sh --ai
```

The AI gets a job that needs three things. Your rules allow two of them. It asks for the third, gets refused, and tells you what it could not get.

To give it your own job, leave this running in one terminal. Ctrl+C stops it.

```bash
scripts/start.sh --no-demo
```

Then ask in a second terminal:

```bash
cd agent && npm run ai -- "What is the latest testnet ledger number?"
```

### Step 7. Use your own agent

This part is for developers. Your code asks for a page. RUA pays for it if your rules allow it.

```ts
import { payAndFetch } from "./src/agent.js";

const result = await payAndFetch("http://localhost:4021/network", console.log);
if (result.refused) console.log("Not paid:", result.refused);
else console.log(result.status, result.body);
```

Leave `scripts/start.sh --no-demo` running, save this file in the `agent/` folder and run it with `npx tsx`.

[Use RUA with your own agent](docs/your-own-agent.md) shows every step: write your own rules, give your agent its permission, and pay from your code. It also shows how a shop can take RUA payments.

### If something does not work

| You see | Do this |
| --- | --- |
| The wallet does not open, or the page says your browser blocked its window | Press **Confirm in wallet**, not only **Add money**. Allow pop-ups for the site: look for the blocked window sign in the address bar. Then press the button again |
| **Set the rules** shows a form for your own computer only | The one-click agent works in wallets made on our website. Sign in there and create one, or [follow this guide](docs/your-own-agent.md) |
| The AI shopper has no box for questions | The AI model is not set up on that site. You can still buy from the **Price list**. [How to add a model](docs/operations.md#turn-on-the-ai-shopper-on-your-site) |
| Your browser could not reach Stellar testnet | Your internet connection dropped, or the test network was busy. Press **Try again** |
| Your wallet does not hold enough for this | Press **Add money** on Overview, then try again. The rules limit what an agent may spend, but the wallet must also hold the money |
| You closed the wallet's window | Nothing was sent. Press **Confirm in wallet** again |
| `missing ...` or `... is too old` | Get the tool it names, then run the script again |
| ``linker `cc` not found`` | Get a C compiler, from the table in step 4 |
| `port 4021 is taken by something ...` | Close the program that uses this port, or your other RUA run. RUA uses 4021, 4022 and 4030 |
| `cannot reach RPC`, or an error about getting XLM | Wait a minute and run it again. It keeps what it already made |
| `the testnet exchange did not sell USDC` | Get some from the page it names, or run it without `--usdc` |
| `policy prover answered 423: locked` | The agent was refused five times in an hour, so it is locked out for an hour. To unlock it now, stop the script and start it again |
| `settings.dotenv_parent_resolution is not set` | You can ignore this. It is a note from the Stellar CLI |

Still stuck? [Ask us](#contact-the-team).

### Keep these files private

The script saves your keys and your rules in files on your computer. Git skips these files, so they do not go to GitHub. Do not share them. Here is [the full list](docs/demo-runbook.md#files-it-creates).

The [`keys/`](keys/README.md) folder in this repo is different. Its files are public on purpose, and there is no secret in them.

## Words to know

| Word | What it means |
| --- | --- |
| AI agent | A program that does a job for you by itself, with the help of an AI model |
| Shop | Any website or service that sells to your agent. The dashboard says merchant |
| Rules | Which shops your agent can pay, the most for each payment and the most in total. The dashboard says policy |
| Mandate | The permission you give to one agent. It has your rules, a start and an end |
| Prover | The small program in your browser or on your computer that knows your rules and makes proofs |
| Proof | A small piece of data that shows a payment fits your rules, without showing the rules. The full name is zero-knowledge proof |
| Commitment | A code made from your rules. It is public, and nobody can turn it back into the rules |
| Smart contract | A program on a blockchain. In RUA it holds the money |
| Ledger | The public record of everything that happens on Stellar |
| x402 | A standard that lets a website ask a program to pay |
| XLM and USDC | XLM is the coin of the Stellar network. USDC is a digital dollar. On the test network they have no value |
| Testnet | A copy of the Stellar network, made for testing |

## Real payments you can check

Everything here is on the public record of the test network. Each link opens on Stellar Expert, a public website that is not ours.

| What happened | See it |
| --- | --- |
| Our live wallet | [`CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS`](https://stellar.expert/explorer/testnet/contract/CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS) |
| The contract that checks the proofs | [`CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO`](https://stellar.expert/explorer/testnet/contract/CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO) |
| The agent pays 0.1 XLM | [`ab9b309c...3ee84c3b`](https://stellar.expert/explorer/testnet/tx/ab9b309ceebe514104e9fdb5110c88277465006bdabef94c50c04af83ee84c3b) |
| The agent pays 0.2 XLM | [`d2b6dce6...2c605810`](https://stellar.expert/explorer/testnet/tx/d2b6dce6cb50efb34accfcaa3b0d0f31522de745eb34c5b7525e60c72c605810) |
| An AI model chooses to buy, 0.1 XLM | [`81d58827...d36f6c8b`](https://stellar.expert/explorer/testnet/tx/81d58827d36c36e0116be05c00b5780c6f88b972bedb086724b6cd08d36f6c8b) |
| An AI model chooses to buy, 0.2 XLM | [`51564d5f...8a75bdd3`](https://stellar.expert/explorer/testnet/tx/51564d5f7127c1dd0b6beab803d76c74888d25726e56232326c2ab498a75bdd3) |
| The AI shopper in the browser buys, 0.1 XLM | [`ad8607c7...77ecebf1`](https://stellar.expert/explorer/testnet/tx/ad8607c751172fcb852c78692c928b41bf02b3641a255c6ca6ac88a677ecebf1) |
| The owner pauses all payments | [`2bc4365d...ebc6e44a`](https://stellar.expert/explorer/testnet/tx/2bc4365dae334f59f5acdb8c8ce6540a7779250aee1556bd7774b0b7ebc6e44a) |
| The owner starts them again | [`07252423...1d477691`](https://stellar.expert/explorer/testnet/tx/072524232d7f9cc6664e4afca05d5cc638d2db92f28f7a64e3d940e61d477691) |
| The owner opens a second mandate | [`c29459c7...5114ce86`](https://stellar.expert/explorer/testnet/tx/c29459c73d29728e4c51e0613ad61861e2430c42bba81739aad88d805114ce86) |
| The owner ends that mandate | [`83b41e8d...b704a50c`](https://stellar.expert/explorer/testnet/tx/83b41e8d204ab7f2bdebb7ffaad7cba6c97497b7835c3006919fd2fcb704a50c) |
| The owner takes out 1 XLM | [`412b91d3...e7ab30eb`](https://stellar.expert/explorer/testnet/tx/412b91d3cfe4f49cc2a98f17610f24e04ca22c39b679c34a885d9735e7ab30eb) |

**What the AI did.** The AI model (GLM-5.3) got a job and a price list. First it asked for the 6 XLM report and got refused, because the private limit was 5 XLM. Then it bought the two things it could, and said what it could not get.

**More tests.** We ran the full list of checks two times on the test network, once with XLM and once with USDC. Both times, 32 of 32 checks passed. [See every step and every payment](docs/testing.md#on-testnet).

## Good to know

- **Testnet only.** Do not use RUA with real money.
- **Payments are public.** Your rules are private, but anyone can see each payment and how much an agent has spent.
- **An agent can guess.** It never sees your rules, but it can learn a little if it tries many payments. After a few refusals, your prover locks it out for a while.
- **We made the proof keys ourselves.** The proof system needs a setup that is done one time. Both parts of it came from us. That is why RUA is for testnet only. [More about the keys](keys/README.md).
- **Keep the prover token safe.** The agent uses it to ask for proofs. A thief could ask too, but only for payments that fit your rules. Change it when you change the agent.
- **Do not lose both keys.** If you lose your owner key and your recovery key, you cannot take the money out any more. Recovery helps when a key is lost. It does not help when the owner key is stolen.
- **Two computers are safer than one.** In the demo, your prover and the agent run on the same computer. You can [run the agent on another machine](docs/your-own-agent.md#run-the-agent-on-another-machine).
- **Shops must support RUA.** RUA uses x402 messages with its own payment type, `rua-zk`. A shop that does not know it cannot take the payment.
- **A wallet needs a little care.** Stellar puts old data away when nobody pays to keep it. The script pays for 30 days. Before they end, run `scripts/extend-ttl.sh`. [More about upkeep](docs/operations.md#upkeep).
- **The dashboard shows about 7 days.** Older payments stay on the public record.
- **One mandate can have up to 8 shops.**

## For developers

The code is open, under the Apache License 2.0.

| Folder | What is in it | Made with |
| --- | --- | --- |
| [`zk/`](zk) | The proof system, and `zkpay`, the tool that writes rules and makes proofs | Rust, arkworks, Groth16 on BN254 |
| [`contracts/`](contracts) | The wallet contract, and the contract that checks proofs | Rust, Soroban |
| [`agent/`](agent) | The agent, the AI shopper, the prover, a demo shop and the receipts | TypeScript, Stellar SDK, x402 v2 messages |
| [`web/`](web) | The website and the dashboard | TypeScript, Vite, Stellar Wallets Kit |
| [`keys/`](keys/README.md) | The public keys of the proof system. No secrets | |
| [`scripts/`](scripts) | `start.sh` and the scripts it uses | Bash |
| [`docs/`](docs/README.md) | How each part works, in detail | |

Good pages to read next: [what RUA is](docs/overview.md), [how the parts fit together](docs/architecture.md), [how the proof works](docs/circuit.md), [how it stays safe](docs/security.md), and [why we made each choice](docs/decisions.md).

Run all the tests:

```bash
cargo test --release --locked --manifest-path zk/Cargo.toml
cargo test --release --locked --manifest-path contracts/Cargo.toml
(cd agent && npm ci && npm test)
(cd web && npm ci && npm test)
scripts/test-start.sh
```

That is 152 tests. They also run on GitHub after every change. [What each test shows](docs/testing.md).

Want to change something? Run the tests first, then open a pull request.

## Contact the team

Do you have a question, an idea or a problem? Write to us.

- **X:** [@tweetbysobur](https://x.com/tweetbysobur)
- **Telegram:** [@tweetbysobur](https://t.me/tweetbysobur)
- **Email:** [tweetbysobur@gmail.com](mailto:tweetbysobur@gmail.com)
- **Found a bug?** [Open an issue on GitHub](https://github.com/tweetbysobur/RUA/issues)

Never send anyone your secret key, your recovery words or your `.env` files. We will never ask for them.

## License

Apache License 2.0. See [LICENSE](LICENSE).
