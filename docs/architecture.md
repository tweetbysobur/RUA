# System architecture

RUA has two sides. The owner's side keeps the spending rules and makes the proofs. The public side, a wallet contract on Stellar testnet, holds the money and pays only with a valid proof. The agent sits between them. It runs [in the owner's browser](#the-agent-in-the-dashboard) or on a computer, as drawn here.

## Components

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#a06b00", "primaryTextColor": "#ffffff", "primaryBorderColor": "#a06b00", "lineColor": "#b5841a", "titleColor": "#16140f", "clusterBkg": "#fbf3dc", "clusterBorder": "#b5841a", "edgeLabelBackground": "#a06b00"}}}%%
flowchart TB
  AI[AI model, optional]
  subgraph AgentHost[Agent's machine]
    A[Agent<br/>agent key, prover token]
  end
  subgraph Merch[Shop]
    M[x402 API<br/>challenge store]
  end
  subgraph Owner[Your machine]
    P[Prover<br/>your rules, zkpay]
    D[Dashboard and<br/>browser wallet<br/>owner key]
  end
  subgraph Chain[Stellar testnet]
    W[Wallet contract]
    V[Verifier contract]
    T[Token contract<br/>XLM or USDC]
  end
  AI -- what to buy --> A
  A -- 1. price --> M
  A -- 2. proof --> P
  A -- 3. payment --> W
  A -- 4. secret --> M
  M -- reads --> W
  P -- reads --> W
  D -- owner actions --> W
  W --> V
  W --> T
```

| Part | Code | What it does |
| --- | --- | --- |
| Wallet contract | `contracts/wallet` | Holds the money and the mandates. Pays only with a valid proof |
| Verifier contract | `contracts/verifier` | Checks Groth16 proofs against the key it was deployed with |
| `zkpay` | `zk/` | Writes policy files, prints commitments and makes proofs |
| Prover | `agent/src/prover-server.ts` | Holds the policies and answers the agent with a proof or a refusal |
| Agent | `agent/src/agent.ts` | Asks a shop, gets a proof, pays and collects |
| AI model | `agent/src/ai.ts` | Reads a price list and picks what to buy. It can be any service with OpenAI-style tool calls |
| Shop | `agent/src/merchant.ts` | Sells live network data over x402 |
| Dashboard | `web/` | Shows the wallet, checks receipts and sends owner actions to your browser wallet to sign |

## One payment

```mermaid
%%{init: {"theme": "base", "sequence": {"noteMargin": 22}, "themeVariables": {"actorBkg": "#a06b00", "actorBorder": "#a06b00", "actorTextColor": "#ffffff", "actorLineColor": "#b5841a", "signalColor": "#a06b00", "signalTextColor": "#a06b00", "noteBkgColor": "#fbf3dc", "noteBorderColor": "#b5841a", "noteTextColor": "#16140f"}}}%%
sequenceDiagram
  participant A as Agent
  participant M as Shop
  participant P as Owner's prover
  participant W as Wallet contract
  participant V as Verifier contract
  A->>M: GET /resource
  M-->>A: 402 PAYMENT-REQUIRED (amount, payTo, asset, challenge c, expiry)
  Note over A: Checks site, payTo, price ceiling,<br/>asset, network, expiry
  Note over A: k = 32 random bytes, ref = sha256(c + k)
  A->>P: POST /prove {mandate, merchant, amount} with its token
  P->>W: Reads the mandate (status, window, commitment, spent, nonce)
  Note over P: Checks token, quotas and policy, then proves
  P-->>A: Proof, or a bare refusal
  A->>W: pay(mandate, merchant, amount, ref, proof), signed by the agent
  W->>V: verify(proof, [commitment, context, merchant id, amount, spent, nonce])
  V-->>W: true
  Note over W: Adds to spent, counts the payment,<br/>marks ref used, transfers, emits paid
  A->>M: GET /resource + PAYMENT-SIGNATURE {tx, c, k}
  Note over M: c is known and in time,<br/>sha256(c + k) is the ref on the ledger,<br/>wallet code and verifier are trusted,<br/>amount and payTo match
  M-->>A: 200 + PAYMENT-RESPONSE (receipt)
```

If the network does not confirm the payment in time, the agent waits longer, then asks the wallet whether the reference was used. It never pays again without an answer.

## The agent in the dashboard

A wallet made on the site can run its agent in the browser, with nothing to install.

| Part | Where | What it does |
| --- | --- | --- |
| Prover | `zk/browser`, built to `web/src/agent/prover.wasm` | The same circuit, proving key and rules as `zkpay`, in a web worker |
| Agent | `web/src/agent/run.ts` | Same steps as `agent/src/agent.ts`, with a key made in the browser |
| Shop | `agent/src/web-shop.ts` | The demo shop as a web function under `/api/shop`. It checks payments with the same code as the local shop |
| AI shopper | `web/src/agent/shopper.ts` | Runs the loop of `agent/src/ai.ts` in the browser. Each purchase goes through the agent above |
| AI model | `agent/src/web-ai.ts` | A web function under `/api/ai` that holds the model's key. It gets the question, the price list, the wallet's public record and the items bought, and returns the next step |

The rules, their salt and the agent's key are saved in the browser's local storage. They are never sent to the site. `scripts/build-browser-prover.sh` rebuilds the prover after a change in `zk/`, and the web tests compare it with `zkpay`.

## Trust boundaries

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#a06b00", "primaryTextColor": "#ffffff", "primaryBorderColor": "#a06b00", "lineColor": "#b5841a", "titleColor": "#16140f", "clusterBkg": "#fbf3dc", "clusterBorder": "#b5841a", "edgeLabelBackground": "#a06b00"}}}%%
flowchart TB
  subgraph TB0[AI model, trusted with nothing]
    MD[task, price list, results]
  end
  subgraph TB1[Owner]
    OK[owner key]
    PF2[policy files, admin token]
  end
  subgraph TB2[Agent]
    AK[agent key]
    PT[prover token, scoped]
  end
  subgraph TB3[Shop]
    CS[challenge store]
  end
  subgraph TB4[Public chain, the security boundary]
    WC[wallet contract: state and rules]
  end
  TB0 -- what to buy --> TB2
  TB2 -- proof request, token --> TB1
  TB2 -- signed payment --> TB4
  TB1 -- owner actions --> TB4
  TB3 -- reads --> TB4
  TB2 -- secret k, after payment --> TB3
```

Rules that hold across the zones:

- Only the contract decides whether money moves. The agent's, the prover's and the shop's checks and the alerts stand in front of it. None of them replaces it.
- The agent never receives the policy, the owner key or the admin token.
- The AI model never receives a key, a token, a proof or the policy.
- The shop receives the secret k only for its own challenge, and only after payment.

## Where it runs

Stellar testnet only. You run the prover next to your policy files. If you start the agent in the dashboard, the prover runs in that browser instead. The dashboard runs from your own copy or from [rua.abdulsobur.xyz](https://rua.abdulsobur.xyz), and reads the ledger straight from your browser.

The demo runs the owner, the agent and the shops on one machine, so owner and agent are separated by process and file, not by host. [Run the agent on another machine](your-own-agent.md#run-the-agent-on-another-machine) shows how to split them.

Contracts are deployed once and reused on later runs. `scripts/start.sh --fresh` deploys new ones.
