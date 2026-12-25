# Owner dashboard

## Dashboard functional specification

Colours, type, motion and components are in the [brand guide](brand/README.md).

### Routes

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

Hash routing and plain TypeScript, no framework. Agents, Spending and Security screens build on the same data.

| View | Shows | Actions | Data source |
| --- | --- | --- | --- |
| Overview | Network, wallet, balance, wallet state, owner, recovery state, alert summary, mandate counts | Pause or resume wallet, withdraw, propose owner, accept owner, cancel recovery, set recovery | live contract state, events |
| Mandates | id, agent, status (with derived Scheduled and Expired), valid until, spent, payments | open, new | live contract state |
| Mandate detail | All PUB fields, payments under it, alerts. If the owner loads the policy file: budget, remaining, merchant labels, marked "local only" | pause, resume, revoke, complete, change window, replace policy | live state, events, owner-only local file |
| New mandate | Form: agent, commitment (from zkpay mandate new), valid from, valid until. Review step before signing | create | local UI state, then contract |
| Activity | All payments, newest first, with merchant, amount, mandate, tx link, receipt link | filter by mandate | events within RPC retention, labelled with the covered range |
| Receipt | Receipt fields and a checklist of each verification step | download JSON | verifyReceipt against live ledger |
| Alerts | Alert history and thresholds | dismiss, adjust thresholds, open action | events, owner-only prover events, local settings |

### State matrix

| State | Shown as |
| --- | --- |
| Loading | Row placeholders with a dash, no fake values |
| Empty | One sentence on the next step, for example "No mandates yet. Create one with zkpay mandate new, then paste its commitment here." |
| Error | Plain message with the failed step and a retry |
| Site files blocked, missing or slow | "The page did not load" or "Still loading the page", with a Reload button. `web/index.html` draws it alone, so it needs no other file |
| JavaScript off | "RUA needs JavaScript" and what to do |
| Awaiting signature | "Confirm in your wallet" with the action named |
| Submitted | "Sent, waiting for the ledger" with tx hash |
| Confirmed | "Done" only after getTransaction is SUCCESS, then data reloads |
| Rejected by wallet | "You cancelled in your wallet" |
| Failed on chain | Contract error name in plain words, for example "Mandate has expired" |
| Paused, expired, revoked, completed | Status dot and word, controls that no longer apply are hidden |

### Acceptance

- Every value on screen traces to live chain state, a verified event, an owner-loaded local file (labelled) or local settings. No mock data.
- Every owner action shows a review step, then the wallet prompt, then a confirmed state from the ledger.
- Works at 375 px wide, keyboard reachable, visible focus, status messages announced.
- Smoke test renders Overview, Mandates, a Mandate detail, Activity and a Receipt against a live testnet wallet with no page errors.
