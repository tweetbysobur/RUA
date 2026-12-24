# Interface QA report, 24 December 2026

Run against the production build and the testnet wallet in the main README. RUA is not production ready and has not had an external audit.

## Commands

```bash
cd web
npm ci
npm test                       # 19 passed, 0 failed
npm run build                  # type check and production build pass
npm install --no-save playwright@1.66.1 axe-core@4.14.1
npx vite preview --port 4173 --strictPort &
W=CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW
node scripts/smoke.mjs http://localhost:4173/ $W dashboard   # passes
node scripts/qa.mjs http://localhost:4173/ $W                # all checks pass; add pages, use, owner or failures to run one part
node scripts/shots.mjs http://localhost:4173/ $W docs        # screenshots
```

The local run used Playwright 1.63.0 with its bundled Chromium. The smoke workflow pins 1.66.1.

## What qa.mjs checks

| Area | Result |
| --- | --- |
| 25 token colour pairs | pass |
| axe, 12 screens at 1280, 820 and 375px | no violations |
| Sideways scroll, same 36 cases | none |
| Text over the hero art, 4 sizes | worst 9.66 to 1 |
| Skip link, sidebar collapse, tooltip, tabs, dialog | pass |
| Phone drawer focus, inert page, Escape | pass |
| Logo returns to the landing page | pass |
| Match cuts forward, back and forward again | pass |
| Direct load and reduced motion | no transition |
| Ten owner actions up to the signature | fee shown, decline sends nothing |
| Policy file | budget and remaining shown, no network request |
| Bad wallet ID, unreadable wallet, failed refresh | handled |
| Dashboard download fails once | retried, opens |
| Dashboard download fails twice | says so, Reload works |
| Testnet never answers | two tries of 20 seconds, then a message and Try again |
| Transactions sent | none |

The owner actions used a stand-in wallet extension that reports the owner's public address and declines every signature.

## Pre-flight per screen

Checks: no glow, grid, gradient or hover lift; no icon tiles; no eyebrow labels or section numbers; nothing said twice; no invented data; no dead controls; fits the brand; no em dashes.

| Screen | Result |
| --- | --- |
| Landing | pass. Halftone texture in the hero only, by the owner's choice. A repeated refusal example was removed. |
| Overview | pass |
| Agents, agent detail | pass |
| Mandates | pass |
| Mandate detail | pass after removing a repeated end time and mandate column, and fixing an event read error |
| New mandate | pass |
| Payments and changes | pass |
| Receipt | pass after removing a repeated wallet row and time |
| Spending | pass. With one merchant its figure equals the total. |
| Alerts | pass after fixing old recoveries that still asked for action |
| Security | pass after removing a repeated network row |

## Bugs found and fixed

- A finished or cancelled recovery was still shown as needing action. Has a test.
- The event scan could fail when RPC dropped its oldest ledger mid request. Has a test.
- The review step said "Sent" before the wallet had signed.
- "Done" disappeared as soon as the data reloaded.
- A payment outside the kept range was blamed on an older wallet.
- A loaded policy file could carry over to another wallet.
- Without a trusted list, two receipt checks showed as passed while comparing a value with itself. They are now left out, with a warning.

## Not verified

- A real signature, a confirmed owner action and its toast. Nothing was signed or sent.
- A real wallet extension, phone hardware, Safari and Firefox.
- A screen reader.
- Animation frame rate. Only one short transition runs at a time.
- The prover refusal panel against a running prover.
- A lint run. The web package has no linter. The type check is the only static check.
- The smoke workflow on GitHub.

## Known limits

- The dashboard script is about 920KB (220KB gzipped), mostly the Stellar SDK and wallet kit. The landing page does not load it.
- Activity, alerts and spending cover only the ledgers public RPC keeps.
- Critique was done by the builder, not by a separate reviewer.
