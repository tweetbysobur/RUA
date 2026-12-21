# System architecture

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 4. System architecture

### 4.1 Context and components

```mermaid
flowchart LR
  subgraph Owner[Owner machine]
    D[Dashboard<br/>web/]
    BW[Browser wallet<br/>owner key]
    P[Prover service<br/>127.0.0.1:4030]
    Z[zkpay CLI]
    PF[(mandate policy files<br/>spend.pk, prover.json)]
  end
  subgraph AgentHost[Agent host]
    A[Agent<br/>agent key, prover token,<br/>agent-policy.json]
    AS[(pending payments<br/>.rua/agent-state.json)]
  end
  subgraph Merch[Merchant]
    M[x402 API]
    MS[(challenge store)]
  end
  subgraph Chain[Stellar testnet]
    W[RUA wallet v2]
    V[Verifier v2]
    T[XLM SAC]
  end
  D --> BW --> W
  D -- reads --> W
  D -. owner-only alerts .-> P
  A -- 402 + challenge --> M
  A -- proof request --> P
  P --> Z --> PF
  P -- reads mandate --> W
  A -- pay with reference --> W
  W --> V
  W --> T
  A -- tx hash + secret --> M
  M --> MS
  M -- reads tx, code hash --> Chain
  A --> AS
```

### 4.2 Payment sequence

```mermaid
sequenceDiagram
  participant A as Agent
  participant M as Merchant
  participant P as Owner prover
  participant W as Wallet v2
  participant V as Verifier
  A->>M: GET /resource
  M-->>A: 402 PAYMENT-REQUIRED (amount, payTo, asset, challenge c, expiresAt)
  Note over A: check origin, payTo, ceiling, asset, network, expiry
  Note over A: k = random 32 bytes, ref = sha256(c + k), save pending record
  A->>P: POST /prove {mandate_id, merchant, amount} with agent token
  P->>W: read mandate (status, window, commitment, spent, nonce)
  Note over P: check token scope, quotas, policy, then prove
  P-->>A: proof (or generic refusal)
  A->>W: pay(mandate_id, merchant, amount, ref, proof) signed by agent
  W->>V: verify(proof, [commitment, context, merchant_id, amount, spent, nonce])
  V-->>W: true
  Note over W: spent += amount, nonce += 1, mark ref used, transfer, emit paid
  A->>M: GET /resource + PAYMENT-SIGNATURE {tx, c, k}
  Note over M: c issued and unexpired, sha256(c + k) == ref in paid event,<br/>trusted wallet code hash and verifier, amount and payTo match
  M-->>A: 200 + PAYMENT-RESPONSE (receipt)
```

### 4.3 Trust boundaries

```mermaid
flowchart TB
  subgraph TB1[Owner trust zone]
    OK[owner key]:::s
    PF2[policy files, proving key, prover admin token]:::s
  end
  subgraph TB2[Agent trust zone]
    AK[agent key]:::s
    PT[prover token, scoped]:::s
  end
  subgraph TB3[Merchant zone]
    CS[challenge store]
  end
  subgraph TB4[Public chain, the security boundary]
    WC[wallet v2 state and rules]
  end
  TB2 -- proof request, token --> TB1
  TB2 -- signed pay --> TB4
  TB1 -- owner calls --> TB4
  TB3 -- reads --> TB4
  TB2 -- secret k on redemption --> TB3
  classDef s fill:#eee,stroke:#111
```

Rules that hold across zones
- Only the contract decides whether money moves. Agent checks, prover checks, merchant checks and alerts are layers in front of it, never instead of it.
- The agent never receives policy contents, the proving key, the owner key or the admin token.
- The merchant receives the secret k only for its own challenge, and only after payment.

### 4.4 Deployment topology

Testnet only. The owner's machine runs the prover and dashboard (Vite dev server). The demo runs agent and merchants on the same machine, so the separation between owner and agent is by process and file, not by host. That is stated in the README. Contracts are deployed once per fresh start and reused on later runs.
