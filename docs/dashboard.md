# Owner dashboard

The dashboard shows a wallet, its mandates and its payments, checks receipts against the ledger and lets the owner act. It is plain TypeScript in [`web/`](../web), with no framework. Your browser reads Stellar testnet itself, so there is no database. The site has two small web functions: the demo shop, and the AI model behind the AI shopper.

## Sign in

Your browser wallet is the account. There is no email, no password and no user database.

| Who | What they see |
| --- | --- |
| Signed out | The sign in screen, at every address of the dashboard. A link that names a wallet, such as the public demo, opens it to read only |
| Signed in, no RUA wallet yet | **Create my wallet**. It deploys the published wallet code with your account as owner. **I already have a RUA wallet** opens one by its contract ID |
| Signed in, with a wallet | That wallet, on any device |

- A wallet made here has an address that follows from your account, so the site can find it again without storing anything.
- A wallet made with `scripts/start.sh` is remembered in your browser once you open it as its owner.
- Connecting shares your address. It gives the site no power: every change needs your signature, and the contract checks it. What the site shows is public on the ledger.
- Your browser keeps the address until you press **Sign out**.

Only the owner's browser wallet can change a RUA wallet. Colours, type and components are in the [brand guide](brand/README.md).

## Run it

`scripts/start.sh` prints the full command for your own wallet when it ends. It looks like this:

```bash
cd web && npm install && VITE_WALLET_ID=C... \
  VITE_TRUSTED_VERIFIERS=C... \
  VITE_TRUSTED_WALLET_WASM_HASHES=... npm run dev
```

Then open http://localhost:5173.

| Setting | What it does |
| --- | --- |
| `VITE_WALLET_ID` | The wallet to open first. `?wallet=C...` in the address does the same |
| `VITE_TRUSTED_WALLET_WASM_HASHES`, `VITE_TRUSTED_VERIFIERS` | The wallet code and verifiers that receipts are checked against. Without them, receipts of your own wallet skip those two checks and say so |
| `VITE_RPC_URL` | Another testnet RPC. The default is `https://soroban-testnet.stellar.org` |
| `VITE_DEMO_WALLET_ID` | The wallet behind the landing page's links |
| `DASHBOARD_ORIGIN` | A setting of your prover, in `agent/owner.env`. Set it if the dashboard does not run on `http://localhost:5173`, or Alerts cannot read your refusals |

A dashboard started this way always opens that wallet. To act as its owner, first [move ownership to an account in your browser wallet](operations.md#manage-it-from-the-dashboard).

## Screens

| Address | Screen | What it shows | What the owner can do |
| --- | --- | --- | --- |
| `#/` | Overview | Balance, wallet state, open mandates, recent payments, anything that needs a look. A new wallet shows its first steps | Pause or resume all payments, accept ownership, add money |
| `#/shop`, `#/shop/:id` | AI shopper | A conversation with the agent that runs in this browser: your questions, its answers, each item bought or refused, and what it may still spend | Ask a question or a follow-up, buy one item from the price list, open or delete past chats |
| `#/guide`, `#/guide/tour` | How to use it | The steps for the browser, ticked off as you do them, where the agent and the prover run, and the commands for your own computer. The second address starts the tour | Take the tour |
| `#/agents` | Agents | Each agent address, what it spent, its active mandates | |
| `#/agents/:address` | One agent | Its mandates and payments | |
| `#/mandates` | Mandates | Each mandate with status, spent, payments, agent and end time | Open **New mandate** |
| `#/mandates/new` | New mandate | A form for the rules of an agent that runs in this browser, and one for an agent on your own computer | Start an agent, create a mandate |
| `#/mandates/:id` | One mandate | Status, spent, agent, window, commitment and its payments. Load your policy file to see budget, limit and shops, read in your browser only | Pause, resume, complete, revoke, change the end time, replace the policy |
| `#/activity` | Payments | Payments and changes, newest first, with a filter by mandate | |
| `#/receipt/:tx` | Receipt | One payment checked against the ledger, line by line | Download the receipt |
| `#/analytics` | Spending | Payments by day, and totals by merchant and by mandate | |
| `#/alerts` | Alerts | What needs a look, or **All clear**. Refusals of agents on your computer, once you connect their prover | Set a warning aside, change the thresholds |
| `#/security` | Security | Owner, recovery address, verifier and asset contracts | Add money, withdraw, propose an owner, set or cancel recovery. The recovery address can start and finish one |

Each screen is made of panels. Press a panel's header to fold or open it, or **Fold all** to do every panel at once. The groups in the sidebar fold the same way, and the sidebar itself folds to icons. Your browser remembers what you folded. Ended mandates and rarely used settings start folded.

Payments, spending and alerts cover the ledgers that public servers still keep, about 7 days. The screens say which ledgers those are.

The **tour** lights up one part of each main page and says what it is for, in eight stops. **Take the tour** is on the sign in page, on Overview and on How to use it. A visitor walks it on the public demo wallet, and an owner on their own. Escape, **Leave the tour** or the browser's back button ends it.

## What you see in each state

| State | What the screen says |
| --- | --- |
| Loading | Grey placeholders. Never a made-up figure |
| Nothing there yet | What to do next, for example "They appear here once an agent pays from this wallet." |
| A read failed | What failed, and a button to try again |
| Site files blocked, missing or slow | "The page did not load" or "Still loading the page", with a Reload button. `web/index.html` draws it alone, so it needs no other file |
| JavaScript off | "RUA needs JavaScript" and what to do |
| Before you sign | The action in plain words, the network, the wallet, the signing account and the highest network fee |
| Waiting for your wallet | "Waiting for your wallet. Confirm the transaction there." |
| Sent | "Sent, waiting for the ledger." with the transaction |
| Confirmed | "Done, confirmed by the ledger." Only after the ledger says so. Then the figures load again |
| Testnet out of reach | It asks again up to three times. Then "Your browser could not reach Stellar testnet", and a **Try again** button |
| Money added or withdrawn | "Wallet balance:" and the new figure. Every page but Overview also has the balance at the top |
| You declined in your wallet | "You cancelled in your wallet. Nothing was sent." |
| Your browser blocked the wallet's window | "Your browser blocked the wallet's window. Allow pop-ups for this site, then press the button again." |
| You closed the wallet's window | "The wallet's window was closed before you confirmed. Nothing was sent." |
| Failed | "Failed:" and the reason the network gave. A transaction that was sent cannot be sent again from there |
| Paused, expired, revoked, completed | A dot and the word. Controls that no longer apply are hidden |

## Rules it keeps

- Every value comes from testnet, from a policy file you loaded or from your browser's settings.
- Every owner action has a review step, then your wallet's own prompt, then the ledger's answer.
- A policy file you load and your prover's admin token stay in the browser tab. They are never uploaded or saved.
- The rules and the key of an agent you start here are saved in this browser only. They are never uploaded.
- Every screen works at 375px wide and by keyboard, and announces status messages.

The checks behind this are in [Testing](testing.md#interface).
