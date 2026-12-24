# RUA brand and interface guide

Test results are in [qa-report.md](qa-report.md). Screenshots are in [screenshots/](screenshots/).

## Palette decision

On 23 December 2026 the owner replaced the emerald and blush palette with white and gold. That decision is fixed. The exact shades below are a proposal and are not yet approved.

| Token | Hex | Role |
| --- | --- | --- |
| `--white` | #FFFFFF | Cards, sidebar, menu bar |
| `--canvas` | #FBFAF7 | Application background, landing bands |
| `--ink` | #16140F | Text, dark button, toasts |
| `--gold` | #D4A537 | Fills only, with ink on it |
| `--gold-hover` | #C29529 | Gold button on hover |
| `--gold-dark` | #7A5A0A | Gold text, links, focus ring, spending bars |
| `--gold-pale` | #FBF3DC | Hover tint, landing drawing and closing section |
| `--red` | #A8261B | Errors and refusals only |
| `--red-pale` | #FBECEA | Danger button on hover |
| `--text-muted` | #5F5A4E | Supporting text |
| `--line` | #E9E4D6 | Dividers |
| `--line-strong` | #857F70 | Input and ghost button borders |

Rules:

- Bright gold is never text.
- No gradients, shine or metallic effects in the interface.
- There is no green. Confirmed states use ink.
- Warnings never rely on hue. They carry the word "Warning" and a triangle, with an ink border.

### Measured contrast

| Foreground on background | Ratio | Needs | Use |
| --- | --- | --- | --- |
| ink on white | 18.40 | 4.5 | Body text |
| ink on canvas | 17.63 | 4.5 | Body text |
| ink on gold | 8.09 | 4.5 | Primary button, current page |
| ink on gold-hover | 6.68 | 4.5 | Button hover |
| ink on gold-pale | 16.61 | 4.5 | Tinted surfaces |
| text-muted on white | 6.86 | 4.5 | Supporting text |
| text-muted on canvas | 6.58 | 4.5 | Supporting text |
| text-muted on gold-pale | 6.20 | 4.5 | Supporting text |
| gold-dark on white | 6.37 | 4.5 | Links, focus ring |
| gold-dark on canvas | 6.11 | 4.5 | Links |
| gold-dark on gold-pale | 5.75 | 4.5 | Links |
| red on white | 7.10 | 4.5 | Errors |
| red on canvas | 6.80 | 4.5 | Errors |
| red on red-pale | 6.18 | 4.5 | Danger hover |
| white on ink | 18.40 | 4.5 | Toast, tooltip, dark button |
| white on gold-wall | 3.34 | 3 | Large words on the hero wall, and the logo |
| gold-text on white | 5.15 | 4.5 | Amounts |
| gold-text on canvas | 4.94 | 4.5 | Amounts |
| gold-text on gold-pale | 4.65 | 4.5 | Amounts on hovered rows |
| gold-wall on canvas | 3.20 | 3 | Dots, icons, control edges |
| line-strong on white | 3.99 | 3 | Control borders |
| line-strong on canvas | 3.82 | 3 | Control borders |

Gold on white is about 2.3 to 1. The gold button therefore has a dark gold edge. Ink text over the hero artwork measured at least 5.50 to 1 at four screen sizes.

In the dashboard gold marks money, live status, icons and actions. Ink is for reading: titles, addresses, dates and labels on gold. Red is only for refused, revoked, paused by the owner, and errors.

## Type and icons

- Geist: interface, headings and product text.
- Inter: longer explanations on the landing page.
- Geist Mono: addresses, hashes, contract IDs and code.
- All three are self hosted from `@fontsource-variable` packages.
- Sizes: 12, 13, 15, 18, 24 and 32px. Hero headline 40 to 88px, bold, Every Word Capitalised. Other headings stay in sentence case.
- Figures are tabular everywhere.
- Lucide icons at 1.75 stroke, 16, 20 or 24px. Icons are never placed in decorative tiles.

The mark is a white bowl under a straight white bar on the wall gold: funds under a limit. It was drawn for this project (`web/src/ui/brand.ts`, `web/public/favicon.svg`). If there is an official logo file, it should replace it.

## Layout

- Spacing: 4, 8, 12, 16, 24, 32, 48 and 64px.
- Radii: 6, 10 and 16px. The landing menu bar is a pill.
- Borders: 1px `--line`. Shadows: `--shadow-1` for cards, `--shadow-2` for floating layers.
- Breakpoints: 640px and 960px. Content width 1080px in the app and 1120px on the landing page.
- Gutters: 16 to 40px.

## Motion

Tokens: `--fast` 150ms, `--medium` 250ms, `--match` 320ms, easing `cubic-bezier(0.22, 1, 0.36, 1)`.

Match cuts use the View Transitions API, so no animation library was added.

- A mandate card, agent card or payment row becomes the header of its detail screen, and back again.
- Source and target share a `data-entity` key such as `mandate:1`. The title and amount move as their own parts.
- Nothing else animates.
- A direct load has no transition.
- With reduced motion, or without the API, screens change at once.
- Going forward, focus moves to the page heading. Going back, focus and scroll return to where you were.

The landing headline plays once per load: words land one by one, the wall rises behind "Private Limits", its battlements go up in steps, then the text and button follow. It ends after 1.1 seconds.

Other motion: the phone drawer slides, toasts rise in, skeletons pulse. All stop under reduced motion.

## Components

All styles are in `web/src/styles/components.css`. Builders are in `web/src/ui/components.ts`.

| Component | Variants and states | Rules |
| --- | --- | --- |
| Button | gold, ghost, danger, dark (landing only), icon; hover, disabled | Label names the action. Hover changes colour only. |
| Input, select | default, focus, file | Always has a visible label. |
| Status | ok (filled circle), warn (triangle), stop (red square), idle (ring) | Always with a word. |
| Card | plain, linked entity, detail header, risk, balance | No nested cards. No one sided accent bars. |
| Table | payments, one mandate | Rows become two column blocks on phones. |
| Tabs | payments and changes | Arrow keys move between tabs. |
| Banner | warning, problem | Starts with that word. |
| Empty, error | empty, error with retry | Says what to do next. |
| Skeleton | wallet and receipt loading | Never shows a placeholder figure. |
| Toast | confirmation | Only after the ledger confirms. |
| Dialog | raw receipt data | Escape closes and returns focus. |
| Drawer | phone navigation | Page behind is inert. |
| Tooltip | collapsed sidebar | Repeats the item's name. |
| Spending bars | by merchant, by mandate | Each bar has its figure in text. |

### Cards by type

- Agent: full address, spent, active mandates. Linked.
- Mandate: number, status, spent, payments, agent, end time. Linked.
- Payment and receipt: amount first, merchant, time, then checks, then ledger details.
- Analytics: one total and two ranked lists, labelled with the ledger range.
- Security and risk: ink or gold border, words first.
- Protocol features: illustrated panels on the landing page.

### Scenes

`web/src/ui/scene.ts` draws the dunes, the wall and the gate as halftone SVG. The owner asked for more expressive cards on 24 December 2026, so the print style now goes beyond the hero.

| Where | What it shows | Source |
| --- | --- | --- |
| Mandate card and detail | Dunes unique to the policy commitment. Gate open only while the mandate is active and the wallet is not paused. The traveller nears the gate as the window runs. | chain state and the clock |
| Agent card and detail | Dunes from the address. One traveller per active mandate, up to six. | chain state |
| Wallet balance | Gate open while agent payments are allowed, shut while paused. | chain state |
| Spending total | One coin per payment, its area is the amount, last 24. | paid events |
| Landing steps | One road cut into four panels: tablet, traveller, key at a shut gate, open gate. | illustration |

A scene never carries information alone. The card says the same thing in words, so scenes are hidden from screen readers. Receipts have a notched top edge instead of a scene.

### Image cards (landing only)

- Real crops of this dashboard reading testnet, 4:3, cropped from the top left.
- Caption below the picture. No text on top of it.
- Hover changes the border colour. The whole picture links to the demo wallet.
- A tinted box and the alt text stand in if the image fails.

## Hero artwork

Gold dunes, a walled path, a closed gate and one traveller stopped at it. It was chosen by the owner and is original work, generated by `web/scripts/hero.py` from a height field, a few solids, a low sun and a two plate halftone screen. No outside image or image service was used.

```bash
python3 web/scripts/hero.py   # needs numpy and Pillow, takes about 4 minutes
```

Outputs in `web/src/landing/img/`: `hero-wide` (1920x1200) and `hero-phone` (780x1456), each as AVIF, WebP and JPEG. AVIF sizes are about 195KB and 80KB.

## Screen inventory

Before this work the dashboard had one header, a row of four links, unstyled lists and one 640px breakpoint. It had no landing page, brand or component set.

| Route | Screen | Before |
| --- | --- | --- |
| no hash, `#home` | Landing | new |
| `#/` | Overview | existed, redesigned |
| `#/agents`, `#/agents/:address` | Agents and agent detail | new |
| `#/mandates`, `/new`, `/:id` | Mandates | existed, redesigned |
| `#/activity` | Payments and changes | existed, redesigned |
| `#/receipt/:tx` | Receipt | existed, redesigned |
| `#/analytics` | Spending | new |
| `#/alerts` | Alerts | existed, redesigned |
| `#/security` | Owner, recovery, verifier, owner controls | split out of Overview |

With a wallet in the address (`?wallet=` or `VITE_WALLET_ID`) an empty hash opens the dashboard, as before.

## Handoff

| Path | What it holds |
| --- | --- |
| `web/src/styles/` | tokens, base, components, app, landing |
| `web/src/ui/` | formatting, icons, mark, scenes, HTML builders, toast |
| `web/src/app/` | state, pure rules, screens, receipt, owner actions, motion, shell |
| `web/src/landing/` | landing page and its images |
| `web/src/config.ts` | demo wallet, verifier and repository address |
| `web/scripts/` | `smoke.mjs`, `qa.mjs`, `shots.mjs`, `hero.py` |

Every value on screen comes from testnet, from a policy file the owner loads, or from browser settings. The only fixtures are in the tests and in `qa.mjs`, where they are labelled.

### Needed from the contracts and docs side

- `web/src/config.ts` repeats the wallet and verifier IDs in the main README. If a new deployment replaces them, update both, then run `shots.mjs` again.
- The main README says the wallet supports Freighter. Wallets Kit 2.8.0 lists that module as "Varial".
- The main README could link to this folder.
