# Security design

How RUA limits what an agent, a website or a leaked key can do, what the alerts watch for, and which risks remain. RUA runs on Stellar testnet and is not for real money.

## Websites that ask for money

The agent pays only the sites in `agent/agent-policy.json`. The file is not secret. Git ignores it, and `agent/agent-policy.example.json` shows the format.

```json
{
  "maxAmountPerRequest": "10000000",
  "merchants": [
    { "origin": "http://localhost:4021", "payTo": ["G...SHOP"], "maxAmount": "5000000" }
  ]
}
```

All of these must hold before the agent asks for a proof:

- The site is on the list. The agent follows at most 3 redirects, and only to sites on the list.
- The price names the same site and the same path that the agent asked for.
- The address to pay is listed for that site. There are no wildcards.
- The price is at or under both ceilings, in the wallet's token, on Stellar testnet, with a challenge that lasts at least 30 more seconds.

Above a ceiling the agent refuses. It does not stop to ask, because agents run unattended (decision D-9). You raise the ceiling or the mandate instead.

What remains: someone who takes over the agent's machine can edit this file. The mandate still caps the damage.

## An agent that guesses your rules

Your prover answers yes or no, so an agent can learn from the answers. `prover.json` limits how much. Only you can read it, and git ignores it.

```json
{
  "network": "testnet",
  "wallet": "C...",
  "mandates": { "1": "mandates/research.json" },
  "tokens": [
    { "name": "agent-a", "sha256": "hex of token", "mandates": [1],
      "perMinute": 10, "refusals": { "max": 5, "windowMinutes": 60 }, "lockMinutes": 60 }
  ],
  "adminTokenSha256": "hex"
}
```

- Tokens are stored as SHA-256 hashes and compared in constant time. Each token is scoped to its mandates.
- Each token has a rate limit and a refusal budget. When the budget runs out the token is locked, and the dashboard raises an alert if it is connected to the prover.
- A refusal never says which rule failed. The agent gets 403 "refused", or 409 "mandate not active", 423 "locked", 429 "too many requests", 401 "unauthorized", 400 for a malformed request and 503 "prover unavailable". No internal error text leaves the prover.
- Before it proves, the prover checks that the policy file matches the commitment on chain. A mismatch is logged for you and not explained to the agent.
- You see the reasons in the prover's log, in `.rua/prover-events.jsonl` (readable only by you) and in the dashboard's Alerts, behind your admin token. The prover answers only on 127.0.0.1.

What remains: inside its refusal budget an agent can still learn a little each hour, for example whether one shop is approved. The [README](../README.md#good-to-know) says so too.

## An agent in the browser

An agent started in the dashboard keeps its key and your rules in one browser. Someone who can read that browser's storage can read the rules and pay the approved shop, up to the limits. They cannot raise a limit, pay anyone else or withdraw, because the contract still checks every proof and only the owner's wallet can change a mandate. The AI shopper does not change this. The model runs on a server and only names the item it wants. The browser asks the prover and pays, so a model that is wrong or tricked still meets the rules. It hears that a purchase was refused, but not why. Your question, the price list, the items it bought and the record of the last three questions in the same chat go to the AI service. Past chats are saved in this browser, and one button deletes them.

To keep the agent and the rules apart, run the agent [on your own computer](your-own-agent.md).

## A new owner, or a lost owner key

- **New owner.** The owner calls `propose_owner` and the new owner calls `accept_owner`. Both must sign, so a typo cannot lock the wallet.
- **Lost key.** The owner can set a recovery address and a delay in advance. `start_recovery`, signed by the recovery address, pauses the wallet and starts the delay. The owner can cancel until `finish_recovery` is called, which works only after the delay. Payments stay paused until the owner resumes them.
- **Delay.** At least 10 minutes.
- The recovery address cannot pay, withdraw or change mandates.

| Scenario | Outcome |
| --- | --- |
| Owner key lost | Recovery address takes over after the delay |
| Recovery key compromised | Attacker can pause the wallet and start a takeover. The owner sees an alert and cancels within the delay |
| Owner key compromised | Attacker has custody and can cancel recovery. Not fixable by recovery. Recovery covers loss, not theft |
| Both lost | Funds stay locked. Agents can still spend inside active mandates until they expire |

## Alerts

The dashboard works alerts out from public events and, if you connect it, from your prover's log. Alerts inform you. They never change a mandate or stop a payment.

| Alert | When | Can you change it | Level |
| --- | --- | --- | --- |
| Burst of payments | 5 payments on one mandate within 10 minutes | Yes, both numbers | Needs a look |
| Budget used fast | Half the budget is gone in the first quarter of the mandate's time. Needs the rules in this browser | No | Needs a look |
| Repeated refusals | 3 refusals for one agent token within an hour, and every lockout. For agents on your computer, once you connect their prover | No | Needs a look |
| Recovery started | Someone starts a recovery of the wallet | No | Needs a look until it is cancelled or finished |
| Large payment | A payment above an amount you set. Off by default | Yes | Info |
| New shop | The first payment to a shop under a mandate | No | Info |
| Owner changes | A mandate is created or changed, the wallet is paused or resumed, or the owner changes | No | Info |

With nothing to look at, the page says **All clear**. Press **I have checked this** to set an alert aside. A running recovery stays until it ends.

Your thresholds stay in your browser. They are reminders for you, not security settings.

## Threat model

| ID | Threat | What stops it | What remains |
| --- | --- | --- | --- |
| T1 | Copied tx hash steals a paid resource | Hash-locked reference, persistent challenges | None known for this flow |
| T2 | Fake contract emits paid | Trusted wasm hash and verifier list | Merchant must keep the list current |
| T3 | Any URL drains budget | Origin and payTo allowlist, ceiling | Compromised agent host can edit its file, mandate still caps |
| T4 | Prover probing | Per-token scope, refusal budget, lockout, alerts | Slow leakage inside the budget |
| T5 | Lost owner key | Time-locked recovery | Both keys lost means locked funds |
| T6 | Proof reuse across wallet, mandate or network | context public input | None known |
| T7 | Race overspend | Per-mandate nonce | None known |
| T8 | Proof forgery | Each key contributor destroys its secret | [Contributors were not independent](../keys/README.md#how-they-were-made). Testnet only |
| T9 | Paying twice when the network is slow | Each reference works once on chain. The agent waits, asks the wallet whether the reference was used, and never pays again without an answer | If the agent stops after paying and before collecting, the payment stands and its data is lost |
| T10 | Lying RPC to prover | Contract rebuilds inputs | Denial only |
| T11 | Lying RPC to merchant | Merchant chooses its RPC | Merchant trusts its RPC |
| T12 | Someone reads the secret on its way to the shop | HTTPS between agent and shop | The demo uses plain HTTP on one machine |
| T13 | Policy leakage via events | Budget and list private, spent public | Payment pattern is public |
| T14 | Script runs against another network | Passphrase check and hard stop | None known |
| T15 | Workflow input injection | Inputs passed through env | Only writers can dispatch |
| T16 | Owner key theft | Hardware or browser wallet, alerts | Total loss of wallet funds. Testnet only |
| T17 | The AI model is tricked or misbehaves | It can only name an item to buy. The agent's list, the prover and the contract decide, and one item is paid for once per task | It can waste money inside the mandate |

One key controls the wallet, and the contributors behind the [proving keys](../keys/README.md) were not independent.
