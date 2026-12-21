# Security design, risk alerts and threat model

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 8. Security designs for M-2, M-3 and M-4

### 8.1 M-2: malicious 402 requests (agent side)

agent/agent-policy.json, not secret, example committed, real file git-ignored

```json
{
  "maxAmountPerRequest": "10000000",
  "merchants": [
    { "origin": "http://localhost:4021", "payTo": ["G...SHOP"], "maxAmount": "5000000" }
  ]
}
```

Rules, all must pass before a proof is requested
- The requested URL's origin is in the list. Redirects are followed manually, at most 3, and only to listed origins.
- The 402's resource URL (or extra.resource) has the same origin as the request.
- payTo is in that origin's list. Processors and aliases are listed explicitly per origin. No wildcards.
- amount <= min(origin maxAmount, maxAmountPerRequest), asset equals the wallet token, network equals stellar:testnet, challenge present with at least 30 s left.
- Anything above the ceiling is refused with "needs owner approval". There is no interactive confirmation for an autonomous agent (decision D-9). The owner raises the ceiling or the mandate instead.

Residual: a compromised agent host can edit its own file. The mandate on chain still caps the damage.

### 8.2 M-3: prover as an oracle

prover.json (owner only, mode 600, git-ignored)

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
- Per-token rate limit and refusal budget. Hitting the budget locks the token and raises an owner alert.
- Agent-facing answers: 200 with proof, 403 {"error":"refused"} for any policy failure, 409 {"error":"mandate not active"} (already public), 423 {"error":"locked"}, 429, 400 for bad input. No internal error text leaves the prover.
- The prover checks that the policy file's commitment equals the mandate's on-chain commitment before proving. A mismatch is an owner-side error and is logged, not explained to the agent.
- Owner diagnostics: a local log file (mode 600) with the failed rule, and GET /admin/events on 127.0.0.1 behind the admin token for the dashboard's owner-only alert panel. The admin token is entered by the owner and kept in memory only.
- Residual: an agent within its refusal budget can still learn a little per hour (for example, whether one candidate merchant is approved). Stated in the README.

### 8.3 M-4: owner rotation and recovery

The current contract cannot be upgraded, so this ships in wallet v2.

- Rotation: propose_owner by the owner, then accept_owner by the new owner. Both signatures are needed, so a typo cannot lock the wallet.
- Recovery: an optional recovery address and delay, set by the owner. start_recovery(new_owner) by the recovery address pauses the wallet and starts the delay. The owner can cancel at any time during the delay. After the delay, finish_recovery by the recovery address makes new_owner the owner.
- Minimum delay: 10 minutes on this testnet build, so tests and the demo can show it. Production would use days. Stated in docs (decision D-10).
- The recovery address cannot pay, withdraw or change mandates.

| Scenario | Outcome |
| --- | --- |
| Owner key lost | Recovery address takes over after the delay |
| Recovery key compromised | Attacker can pause the wallet and start a takeover. The owner sees an alert and cancels within the delay |
| Owner key compromised | Attacker has custody and can cancel recovery. Not fixable by recovery. Recovery covers loss, not theft |
| Both lost | Funds stay locked. Agents can still spend inside active mandates until they expire |


## 9. Risk monitoring specification

Alerts inform the owner. They never change a mandate or block a payment by themselves. Wording states what happened, never calls a payment fraud.

| Alert | Source | Rule (default) | Configurable | Kind |
| --- | --- | --- | --- | --- |
| Payment burst | paid events | 5 or more payments on one mandate within 10 minutes | count and window | Actionable: offers Pause mandate |
| Fast budget use | paid events, plus budget if the owner loaded the policy file | Spent over 50 percent of budget within 25 percent of the window. Without the file: spending rate above an owner-set amount per hour | percent or rate | Actionable |
| Repeated refusals | prover admin events | 3 or more refusals for one token within 60 minutes, and every lockout | count | Actionable: offers Revoke mandate |
| First payment to a merchant | paid events | First paid for (mandate, merchant) | on or off | Informational |
| Mandate changes | mandate events | Any status, window or policy change, and expiry within 24 hours | on or off | Informational |
| Large payment | paid events | amount above an owner-set alert amount (separate from the private limit) | amount | Informational |
| Recovery started | recovery events | Any recovery_started | always on | Actionable: offers Cancel recovery |

False positives are expected for bursts during demos. The owner can dismiss an alert, and dismissals are stored locally. Thresholds live in the browser, are not security settings, and never leave the device.


## 12. Threat model and residual risks

| ID | Threat | Mitigation in this plan | Residual |
| --- | --- | --- | --- |
| T1 | Copied tx hash steals a paid resource (H-1) | Hash-locked reference, persistent challenges | None known for this flow |
| T2 | Fake contract emits paid | Trusted wasm hash and verifier list | Merchant must keep the list current |
| T3 | Any URL drains budget (M-2) | Origin and payTo allowlist, ceiling | Compromised agent host can edit its file, mandate still caps |
| T4 | Prover probing (M-3) | Per-token scope, refusal budget, lockout, alerts | Slow leakage inside the budget |
| T5 | Lost owner key (M-4) | Time-locked recovery | Both keys lost means locked funds |
| T6 | Proof reuse across wallet, mandate or network | context public input | None known |
| T7 | Race overspend | Per-mandate nonce | None known |
| T8 | Proof forgery | Phase-2 secret destroyed by each contributor | Contributors not independent (M-1). Testnet only |
| T9 | Double payment on uncertain submit | Reference uniqueness on chain, pending record, reference_used check before retry | None known while the record survives |
| T10 | Lying RPC to prover | Contract rebuilds inputs | Denial only |
| T11 | Lying RPC to merchant | Merchant chooses its RPC | Merchant trusts its RPC |
| T12 | Secret k sniffed in transit | HTTPS in production | Demo uses localhost HTTP |
| T13 | Policy leakage via events | Budget and list private, spent public | Payment pattern is public |
| T14 | Script runs against mainnet | Passphrase check and hard stop | None known |
| T15 | Workflow input injection | Inputs passed through env | Only writers can dispatch |
| T16 | Owner key theft | Hardware or browser wallet, alerts | Total loss of wallet funds. Testnet only |

Not ready for real money: no independent audit, no independent ceremony, owner key is a single point of custody.
