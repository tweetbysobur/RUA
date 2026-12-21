# Owner dashboard

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 10. Dashboard functional specification

### 10.1 Brand refinement

Keep: wordmark "RUA", ink #111214 on white, one accent (ink), document-style label and value rows, tabular figures, status as a dot plus text, system sans and mono.
Refine:
- Add one attention colour for alerts, ink and fill split so text passes contrast. Measure with a contrast tool before use (target 4.5:1 for text).
- Every amount shows stroops-exact formatting from bigint, with the asset and network next to it.
- A small footer line on every page: "Stellar testnet. Testnet keys, phase-2 contributors not independent."
- No gradients, glows, tinted pills or decorative icon tiles. Check every screen at 375 px width.

### 10.2 Routes

```mermaid
flowchart TD
  O["#/ Overview"] --> ML["#/mandates"]
  ML --> MD["#/mandates/:id"]
  ML --> MN["#/mandates/new"]
  O --> AC["#/activity"]
  AC --> RC["#/receipt/:tx"]
  MD --> RC
  O --> AL["#/alerts"]
```

Seven views, hash routing, plain TypeScript as today (no new framework).

| View | Shows | Actions | Data source |
| --- | --- | --- | --- |
| Overview | Network, wallet, balance, wallet state, owner, recovery state, alert summary, mandate counts | Pause or resume wallet, withdraw, propose owner, accept owner, cancel recovery, set recovery | live contract state, events |
| Mandates | id, agent, status (with derived Scheduled and Expired), valid until, spent, payments | open, new | live contract state |
| Mandate detail | All PUB fields, payments under it, alerts. If the owner loads the policy file: budget, remaining, merchant labels, marked "local only" | pause, resume, revoke, complete, change window, replace policy | live state, events, owner-only local file |
| New mandate | Form: agent, commitment (from zkpay mandate new), valid from, valid until. Review step before signing | create | local UI state, then contract |
| Activity | All payments, newest first, with merchant, amount, mandate, tx link, receipt link | filter by mandate | events within RPC retention, labelled with the covered range |
| Receipt | Receipt fields and a checklist of each verification step | download JSON | verifyReceipt against live ledger |
| Alerts | Alert history and thresholds | dismiss, adjust thresholds, open action | events, owner-only prover events, local settings |

### 10.3 State matrix

| State | Shown as |
| --- | --- |
| Loading | Row placeholders with a dash, no fake values |
| Empty | One sentence on the next step, for example "No mandates yet. Create one with zkpay mandate new, then paste its commitment here." |
| Error | Plain message with the failed step and a retry |
| Awaiting signature | "Confirm in your wallet" with the action named |
| Submitted | "Sent, waiting for the ledger" with tx hash |
| Confirmed | "Done" only after getTransaction is SUCCESS, then data reloads |
| Rejected by wallet | "You cancelled in your wallet" |
| Failed on chain | Contract error name in plain words, for example "Mandate has expired" |
| Paused, expired, revoked, completed | Status dot and word, controls that no longer apply are hidden |

### 10.4 Acceptance

- Every value on screen traces to live chain state, a verified event, an owner-loaded local file (labelled) or local settings. No mock data.
- Every owner action shows a review step, then the wallet prompt, then a confirmed state from the ledger.
- Works at 375 px wide, keyboard reachable, visible focus, status messages announced.
- Smoke test renders Overview, Mandates, a Mandate detail, Activity and a Receipt against a live testnet wallet with no page errors.
