# RUA brand and interface guide

Test results are in [testing.md](../testing.md). Screenshots are in [screenshots/](screenshots/).

## Palette

White and gold.

| Token | Hex | Role |
| --- | --- | --- |
| `--white` | #FFFFFF | Cards, sidebar, menu bar, every word on gold |
| `--canvas` | #FBFAF7 | Application background, landing bands |
| `--ink` | #16140F | Text on white, toasts |
| `--gold-deep` | #A06B00 | Behind words of any size: buttons, current page, table heads, card text |
| `--gold-deep-hover` | #855900 | The same on hover, commands on gold |
| `--gold-wall` | #B5841A | Behind large words: headline wall, card names, amounts, closing section. Also the logo, icons, dots and control edges |
| `--gold` | #D4A537 | Artwork, spending bars and edges. Never behind words |
| `--gold-text` | #8F660C | Amounts, first words of landing headings |
| `--gold-dark` | #7A5A0A | Links, focus ring, words on the pale tint |
| `--gold-pale` | #FBF3DC | Hover tint |
| `--red` | #A8261B | Errors and refusals only |
| `--red-pale` | #FBECEA | Danger button on hover |
| `--text-muted` | #5F5A4E | Supporting text |
| `--line` | #E9E4D6 | Dividers |
| `--line-strong` | #857F70 | Input and ghost button borders |

Rules:

- Words on gold are white. Black never sits on gold.
- Small words sit on `--gold-deep`. `--gold-wall` takes large words only: 24px, or 19px bold.
- Bright gold (`--gold`) is never text and never sits behind text.
- No gradients, shine or metallic effects in the interface.
- There is no green. Confirmed states use a gold dot and a word.
- Warnings never rely on hue. They carry the word "Warning" and a triangle, with a gold border.

### Measured contrast

| Foreground on background | Ratio | Needs | Use |
| --- | --- | --- | --- |
| ink on white | 18.40 | 4.5 | Body text |
| ink on canvas | 17.63 | 4.5 | Body text |
| white on gold-deep | 4.57 | 4.5 | Buttons, current page, table heads, cards |
| white on gold-deep-hover | 6.13 | 4.5 | The same on hover, commands |
| white on gold-wall | 3.34 | 3 | Large words, and the logo |
| text-muted on white | 6.86 | 4.5 | Supporting text |
| text-muted on canvas | 6.58 | 4.5 | Supporting text |
| gold-dark on white | 6.37 | 4.5 | Links, focus ring |
| gold-dark on canvas | 6.11 | 4.5 | Links |
| gold-dark on gold-pale | 5.75 | 4.5 | Menu links, tabs and white buttons on hover |
| red on white | 7.10 | 4.5 | Errors |
| red on canvas | 6.80 | 4.5 | Errors |
| red on red-pale | 6.18 | 4.5 | Danger hover |
| white on ink | 18.40 | 4.5 | Toast, tooltip |
| gold-text on white | 5.15 | 4.5 | Amounts |
| gold-text on canvas | 4.94 | 4.5 | Amounts |
| gold-wall on canvas | 3.20 | 3 | Dots, icons, control edges |
| line-strong on white | 3.99 | 3 | Control borders |
| line-strong on canvas | 3.82 | 3 | Control borders |

Ink text over the hero artwork measured at least 5.50 to 1 at four screen sizes. `qa.mjs` reads the colour of every word that sits on gold, on every screen, and of the main controls under the pointer. It fails on black.

In the dashboard gold marks money, live status, icons and actions. Ink is for reading: titles, addresses and dates on white. Red is only for refused, revoked, paused by the owner, and errors.

## Type and icons

- Geist: interface, headings and product text.
- Inter: longer explanations on the landing page.
- Geist Mono: addresses, hashes, contract IDs and code.
- All three are self hosted from `@fontsource-variable` packages.
- Dashboard sizes: 12, 13, 15, 18, 24 and 32px.
- Landing sizes: hero headline 40 to 88px, section headings 36 to 68px, card names 24 to 30px. Tight tracking, line height close to 1.
- The hero headline has Every Word Capitalised. Other headings stay in sentence case, with the first words in gold.
- Figures are tabular everywhere.
- Lucide icons at 1.75 stroke, 16, 20 or 24px. Icons are never placed in decorative tiles.

The mark is a white bowl under a straight white bar on the wall gold: funds under a limit. It was drawn for this project (`web/src/ui/brand.ts`, `web/public/favicon.svg`).

## Layout

- Spacing: 4, 8, 12, 16, 24, 32, 48 and 64px.
- Radii: 6, 10 and 16px. The landing menu bar is a pill.
- Borders: 1px `--line`. Shadows: `--shadow-1` for cards, `--shadow-2` for floating layers.
- Breakpoints: 640px and 960px. Content width 1080px in the app and 1120px on the landing page.
- Gutters: 16 to 40px.

## Motion

Tokens: `--fast` 150ms, `--medium` 250ms, `--match` 320ms. Things that arrive use `--ease`, `cubic-bezier(0.22, 1, 0.36, 1)`. Things that travel use `--ease-move`, `cubic-bezier(0.77, 0, 0.175, 1)`. Only transform, opacity and clip-path move. No animation library was added.

### Into the dashboard: crash zoom

The gate is the picture of the product, so the way in goes through it (`web/src/landing/gate.ts`).

1. You press a link to the dashboard. The page rushes at the gate on screen, and its doors grow over it until they fill the screen. 600ms.
2. The dashboard loads and reads the wallet behind the shut doors. If the download is slow, the bar says "Loading the dashboard".
3. The doors open on the real figures. 520ms.

- With no gate in view, the doors swing shut over the page first. 340ms.
- The address changes at the click. Back returns to the same place on the page, with no doors.
- If the dashboard cannot load, the doors open on the message.
- A new tab, a keyboard modifier or reduced motion skips the doors.

### On the landing page

Each drawing acts out the sentence next to it, once, when most of it is on screen (`web/src/landing/motion.ts`).

| Where | What happens |
| --- | --- |
| Headline | Words land one by one, the wall rises behind "Private Limits", then the first payment comes out of the picture and is stamped. Ends after 1.4 seconds. |
| Gatehouse | The building comes up out of the sand, the tower first. On a phone the lower floors already stand and the top one goes up on them. |
| Private limits | Three rules are blanked out, then sealed. |
| Proven payments | A key opens the gate and is used up. A new one appears for the next payment. |
| Owner control | The gate shuts before the traveller reaches it, and the bar drops. |
| Try it | The command types itself in. The two slips slide up. |
| Limit drawing | Two payments go through. The third hits the wall and shows how far over it was. |
| Tabs | The gold marker glides, and the panel comes in from the side you moved towards. |

The arrow keys change tabs at once. Coming back from the dashboard does not replay the opening. A printed page is complete.

### In the dashboard: match cuts

These use the View Transitions API.

- A mandate card, agent card or payment row becomes the header of its detail screen, and back again.
- Source and target share a `data-entity` key such as `mandate:1`. The title and amount move as their own parts.
- A direct load has no transition.
- Without the API, screens change at once.
- Going forward, focus moves to the page heading. Going back, focus and scroll return to where you were.

Buttons give a little when pressed. The phone drawer slides, toasts rise in and skeletons pulse. With reduced motion none of this moves, and every page is complete at once.

## Components

All styles are in `web/src/styles/components.css`. Builders are in `web/src/ui/components.ts`.

| Component | Variants and states | Rules |
| --- | --- | --- |
| Button | gold, ghost, danger, icon; hover, pressed, disabled | Label names the action. Hover changes colour only. A press scales to 0.97. |
| Input, select | default, focus, file | Always has a visible label. |
| Status | ok (filled circle), warn (triangle), stop (red square), idle (ring) | Always with a word. |
| Card | plain, linked entity, detail header, risk, balance | No nested cards. No one sided accent bars. |
| Table | payments, one mandate | Rows become two column blocks on phones. |
| Tabs | payments and changes; landing row with a gold marker | Arrow keys move between tabs. |
| Banner | warning, problem | Starts with that word. |
| Empty, error | empty, error with retry | Says what to do next. |
| Skeleton | wallet and receipt loading | Never shows a placeholder figure. |
| Toast | confirmation | Only after the ledger confirms. |
| Dialog | raw receipt data | Escape closes and returns focus. |
| Drawer | phone navigation | Page behind is inert. |
| Tooltip | collapsed sidebar | Repeats the item's name. |
| Spending bars | by merchant, by mandate | Each bar has its figure in text. |
| Panel | open, folded, with a link beside it | Its header folds it. The browser remembers. |
| Tour card | first, middle and last stop | One light on the page, one short text. Escape leaves. On a phone it sits at the bottom edge. |

### Cards by type

- Agent: full address, spent, active mandates. Linked.
- Mandate: number, status, spent, payments, agent, end time. Linked.
- Payment and receipt: amount first, merchant, time, then checks, then ledger details.
- Spending: one total, a column of blocks for each day and two ranked lists, labelled with the ledger range.
- Security and risk: ink or gold border, words first.

### Cards on the landing page

- Payment slip: amount in white on the lighter gold, what it bought on the deep gold, a torn edge, then the ledger details on white.
- Gatehouse: the three things drawn as one building in the dunes, centred under its heading. The names are on the top course of its wall, the text on the deep gold below, and each doorway shows what the words mean. Under 800px the three parts stack into a tower.
- Slip card: a gold head with a torn lower edge, then ink on white.
- Drawing card: the point in the gold head, the chart in white on the deep gold.

### Scenes

`web/src/ui/scene.ts` draws the dunes, the wall and the gate as halftone SVG, in the print style of the hero.

| Where | What it shows | Source |
| --- | --- | --- |
| Mandate card and detail | Dunes unique to the policy commitment. Gate open only while the mandate is active and the wallet is not paused. The traveller nears the gate as the window runs. | chain state and the clock |
| Agent card and detail | Dunes from the address. One traveller per active mandate, up to six. | chain state |
| AI shopper | The mascot: the hooded traveller with the RUA mark for a face. Standing in a small temple, on dunes unique to the wallet before a chat and at the head of the chat after that, with its face beside each answer. A Greek key band and two columns frame the chat. `web/src/ui/mascot.ts` | illustration |
| Wallet balance | Gate open while agent payments are allowed, shut while paused. | chain state |
| Landing page | A gatehouse with three doorways (a sealed tablet, a gate opened by a key, a gate shut in front of a traveller), a white bowl of coins, and the last gate. | illustration |

A scene never carries information alone. The card says the same thing in words, so scenes are hidden from screen readers. Receipts have a notched top edge instead of a scene.

### Screenshots (landing only)

- Real crops of this dashboard reading testnet, 4:3, cropped from the top left.
- They stand in a printed gold frame and run off its lower edge. No text on top of them.
- The alt text says what the screen shows.

## Landing page

One question per section, in the order a visitor asks them.

| Section | What it answers |
| --- | --- |
| Hero | What is this? |
| Payment slip | Does it work? Three real results: paid, refused, checked. |
| Three things | Why would I want it? |
| How it works | What happens, step by step, with the real thing beside it. |
| Try it | How do I run it? |
| Proof on chain | Where can I check? |
| Common questions | What could go wrong? |
| Last gate | One button, into a live wallet. |

## Hero artwork

Gold dunes, a walled path, a closed gate and one traveller stopped at it. It is original work, generated by `web/scripts/hero.py` from a height field, a few solids, a low sun and a two plate halftone screen. No outside image or image service was used.

```bash
python3 web/scripts/hero.py   # needs numpy and Pillow, takes about 4 minutes
```

Outputs in `web/src/landing/img/`: `hero-wide` (1920x1200) and `hero-phone` (780x1456), each as AVIF, WebP and JPEG. AVIF sizes are about 195KB and 80KB.

## Screen inventory

| Route | Screen |
| --- | --- |
| no hash, `#home` | Landing |
| `#/` | Overview |
| `#/shop`, `#/shop/:id` | AI shopper |
| `#/guide`, `#/guide/tour` | How to use it, and the tour |
| `#/agents`, `#/agents/:address` | Agents and agent detail |
| `#/mandates`, `#/mandates/new`, `#/mandates/:id` | Mandates |
| `#/activity` | Payments and changes |
| `#/receipt/:tx` | Receipt |
| `#/analytics` | Spending |
| `#/alerts` | Alerts |
| `#/security` | Owner, recovery, verifier, owner controls |

Signed out and without a wallet in the address, every dashboard route shows the sign in screen. With a wallet in the address (`?wallet=` or `VITE_WALLET_ID`) an empty hash opens the dashboard.

## Handoff

| Path | What it holds |
| --- | --- |
| `web/src/styles/` | tokens, base, components, app, landing |
| `web/src/ui/` | formatting, icons, mark, scenes, HTML builders, toast |
| `web/src/app/` | state, pure rules, screens, AI shopper, guide, tour, receipt, owner actions, motion, shell |
| `web/src/agent/` | the agent, the prover and the chats that run in the browser |
| `web/src/landing/` | landing page, its gatehouse (`doorways.ts`), its motion (`motion.ts`), the way in (`gate.ts`) and its images |
| `web/src/config.ts` | demo wallet, verifier and repository address |
| `web/scripts/` | `smoke.mjs`, `qa.mjs`, `signin.mjs`, `agent.mjs`, `owner.mjs`, `security.mjs`, `tour.mjs`, `shots.mjs`, `hero.py` |

Every value on screen comes from testnet, from a policy file the owner loads, or from browser settings. The only fixtures are in the tests and in `qa.mjs`, where they are labelled.

`web/src/config.ts` repeats the wallet and verifier IDs in the main README. After a new deployment, update both and run `shots.mjs` again.
