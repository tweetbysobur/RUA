/**
 * The landing page. Every claim here is in the main README, and every picture
 * is a screenshot of this dashboard reading testnet or a drawing of the protocol.
 */
import { DEMO_VERIFIER, DEMO_WALLET, REPOSITORY } from "../config";
import { mark } from "../ui/brand";
import { type Scene, bowl, coin, key, scene, tablet, traveller, watchtower } from "../ui/scene";
import phoneAvif from "./img/hero-phone.avif";
import phoneJpg from "./img/hero-phone.jpg";
import phoneWebp from "./img/hero-phone.webp";
import wideAvif from "./img/hero-wide.avif";
import wideJpg from "./img/hero-wide.jpg";
import wideWebp from "./img/hero-wide.webp";
import mandateShot from "./img/mandate.jpg";
import receiptShot from "./img/receipt.jpg";

const demo = `?wallet=${DEMO_WALLET}#/`;
const explorer = "https://stellar.expert/explorer/testnet";
const contract = (id: string) => `<a class="mono" href="${explorer}/contract/${id}" rel="noreferrer">${id}</a>`;
const tx = (hash: string) => `<a class="mono" href="${explorer}/tx/${hash}" rel="noreferrer">${hash.slice(0, 8)}...${hash.slice(-8)}</a>`;
const rows = (list: [string, string][]) => `<dl class="doc">${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;

/** The run of the AI demo on the wallet above, 24 December 2026. Listed in the README. */
const LEDGER_TX = "81d58827d36c36e0116be05c00b5780c6f88b972bedb086724b6cd08d36f6c8b";
const FEES_TX = "51564d5f7127c1dd0b6beab803d76c74888d25726e56232326c2ab498a75bdd3";
const SHOP = "GDEOMT4TCHJLQE3DCQTZKQSE3JX62XQY4MJTWDLGLR36JCFU5K6A3VKV";
const receipt = `${demo}receipt/${FEES_TX}`;

/** Tabs: buttons over panels. wire() below makes them work. */
const tabs = (id: string, label: string, list: [string, string][]) => `
<div class="tabset" id="${id}">
  <div class="tablist" role="tablist" aria-label="${label}">${list
    .map(([name], i) => `<button type="button" role="tab" id="${id}-tab-${i}" aria-controls="${id}-panel-${i}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}">${name}</button>`)
    .join("")}</div>
  ${list.map(([, body], i) => `<div role="tabpanel" id="${id}-panel-${i}" aria-labelledby="${id}-tab-${i}" tabindex="0"${i ? " hidden" : ""}>${body}</div>`).join("")}
</div>`;

const slip = (amount: string, what: string, stamp: string, refused: boolean, list: [string, string][]) => `
<div class="slip">
  <div class="slip-top"><div><strong>${amount}</strong><p>${what}</p></div><span class="stamp${refused ? " no" : ""}">${stamp}</span></div>
  ${rows(list)}
</div>`;
const payments = tabs("pay", "Payments from the demo", [
  ["Pay a shop", slip("0.2 XLM", "Live network fee data, picked by an AI model", "Proof checked", false, [["To", `<span class="mono">${SHOP}</span>`], ["Transaction", tx(FEES_TX)]])],
  ["Over the limit", slip("6 XLM", "A full network report, picked by the same model", "Refused", true, [["Why", "Over the private 5 XLM limit. The agent is told only that it was refused."], ["Transaction", "None. Nothing was sent."]])],
  ["Check a receipt", slip("0.2 XLM", "Payment number 3 under mandate #1", "On the ledger", false, [["Ledger", "6420662"], ["Network fee", "0.0026142 XLM"], ["Receipt", `<a href="${receipt}">Check it against the ledger</a>`]])],
]);

const PANEL = 300;
const dunes = (seed: string, rest: Partial<Scene>) => scene({ seed, width: PANEL, height: 150, ...rest });
const card = (art: string, title: string, text: string) => `<li>${art}<h3>${title}</h3><p>${text}</p></li>`;

const steps = (list: string[], screen: string) => `<div class="steps"><ol>${list.map((s) => `<li>${s}</li>`).join("")}</ol>${screen}</div>`;
const shot = (src: string, alt: string) => `<img class="screen" src="${src}" alt="${alt}" width="1140" height="855" loading="lazy" />`;
const aiRun = `<figure class="run"><pre class="code" tabindex="0" aria-label="Output of the AI demo"><code>AI wants the full network report, 6 XLM
the owner's policy refused this payment
<b class="no">No transaction sent</b>

AI wants the latest ledger, 0.1 XLM
proof ready for payment #2 of mandate 1
<b>paid on chain, tx ${LEDGER_TX.slice(0, 8)}</b>

AI wants the fee data, 0.2 XLM
proof ready for payment #3 of mandate 1
<b>paid on chain, tx ${FEES_TX.slice(0, 8)}</b></code></pre><figcaption>Shortened from the testnet run on 24 December 2026.</figcaption></figure>`;
const how = tabs("flow", "How it works", [
  ["Set a mandate", steps(["<b>Write the rules.</b> Approved merchants, a limit per payment, a total budget and an end time.", "<b>Keep them.</b> The rules stay in a file with you and your prover. Only a commitment goes on chain.", "<b>Sign once.</b> The mandate names one agent. You can pause or revoke it later."], shot(mandateShot, "Mandate #1 in the dashboard: active, 0.6 XLM spent in 4 payments, and the agent's address"))],
  ["Agent pays with a proof", steps(["<b>The agent picks.</b> A shop answers with an x402 price. In the demo an AI model decides what to buy.", "<b>Your prover answers.</b> It returns a proof if the payment fits the rules. If not, it says refused.", "<b>The contract checks.</b> It verifies the proof against its own record of spending, then pays. Each proof works once."], aiRun)],
  ["Anyone checks the receipt", steps(["<b>Open a payment.</b> The receipt shows the amount, the merchant, the mandate and the ledger.", "<b>Compare it.</b> The dashboard reads the ledger again and checks each line.", "<b>See what is missing.</b> The limit, the budget and the approved list are not there."], shot(receiptShot, "Receipt for one testnet payment: network, fee, transaction, ledger, mandate and spending so far"))],
]);

/** Three real demo amounts drawn to scale against the private limit. */
const X0 = 20;
const PER_XLM = 50;
const WALL = X0 + 5 * PER_XLM;
const bricks = Array.from({ length: 17 }, (_, r) => `M${WALL} ${20 + r * 12}h18M${WALL + (r % 2 ? 6 : 12)} ${20 + r * 12}v12`).join("");
const sent = (y: number, xlm: number) =>
  `<text x="${X0}" y="${y - 10}" font-weight="600">${xlm} XLM, sent</text><rect x="${X0}" y="${y}" width="${xlm * PER_XLM}" height="20" fill="#d4a537" stroke="#16140f" stroke-width="1.5"/>`;
const limitDrawing = `<figure class="drawing">
  <svg viewBox="0 0 350 262" role="img" aria-labelledby="draw-title">
    <title id="draw-title">Three amounts to scale against a 5 XLM limit. 0.1 and 0.2 XLM fit far inside it and were sent. 6 XLM would pass the limit and was refused.</title>
    <path d="M${X0} 232h${6.4 * PER_XLM}" stroke="#16140f" stroke-width="1.5"/>
    <g fill="#16140f" font-size="14">${sent(56, 0.1)}${sent(116, 0.2)}
    <text x="${X0}" y="166" font-weight="600" fill="#a8261b">6 XLM, refused</text>
    <rect x="${X0}" y="176" width="${6 * PER_XLM}" height="20" fill="none" stroke="#a8261b" stroke-width="2" stroke-dasharray="5 4"/>
    <rect x="${WALL}" y="20" width="18" height="212" fill="#e2c471" stroke="#16140f" stroke-width="1.5"/><path d="${bricks}" stroke="#16140f" stroke-width=".8"/>
    <text x="${WALL + 9}" y="252" text-anchor="middle">5 XLM limit</text><text x="${X0}" y="252">0</text></g>
  </svg>
  <figcaption>Amounts from the testnet demo, to scale. The limit is private: the chain never sees the number.</figcaption>
</figure>`;

/** Words land one by one, then the wall goes up behind the last two. */
const headline =
  "Let Your Agent Pay Inside".split(" ").map((w, i) => `<span class="word" style="--i:${i}">${w}</span>`).join(" ") +
  ` <span class="wall"><span>Private Limits</span></span>`;

const faq: [string, string][] = [
  ["Is this real money?", "No. RUA runs on Stellar testnet, where XLM has no value. It has had no external audit, and both circuit setup contributions came from the builder, so do not use it for real funds."],
  ["Who can see my limits?", "You and the prover you run. The chain holds only a commitment. Everyone can see each payment's merchant and amount, the mandate it used and that mandate's running total. An agent can learn a little by trying different payments, so the prover limits and locks out repeated tries."],
  ["Where is the AI?", "It does the shopping. In the demo an AI model gets a task, reads a price list and decides what to buy. It never sees a key or your limits."],
  ["What stops a replay?", "Each proof is tied to one payment number, so the contract accepts it once. A transaction hash is public, so the agent also keeps a secret per payment, and the demo shop refuses a copied hash."],
  ["Can I stop my agent?", "Yes. Pause one mandate or the whole wallet, or revoke a mandate for good. You can also withdraw at any time."],
  ["What if someone steals the agent's key?", "The key alone cannot spend. Each payment also needs a proof from your prover, which has its own token. If both leak, payments still have to fit the mandate until you pause or revoke it."],
  ["What if I lose the owner key?", "A recovery address you set earlier can take over after a delay. If both keys are lost, the funds are stuck."],
];

const page = `
<a class="skip" href="#content">Skip to content</a>
<header class="nav">
  <a class="brand" href="#home">${mark()}RUA</a>
  <nav aria-label="Page"><a href="#how">How it works</a><a href="#try">Try it</a><a href="#proof">On chain</a><a href="#faq">FAQ</a></nav>
  <a class="btn" href="#/">Open dashboard</a>
</header>
<main id="content" tabindex="-1">
  <section class="hero">
    <div class="hero-text">
      <h1>${headline}</h1>
      <p>Choose who it may pay, how much and until when. On Stellar testnet, the contract checks a zero-knowledge proof before money moves.</p>
      <a class="btn dark" href="${demo}">See a live testnet wallet</a>
    </div>
    <picture>
      <source media="(max-width: 640px)" type="image/avif" srcset="${phoneAvif}" width="780" height="1456" />
      <source media="(max-width: 640px)" type="image/webp" srcset="${phoneWebp}" width="780" height="1456" />
      <source media="(max-width: 640px)" srcset="${phoneJpg}" width="780" height="1456" />
      <source type="image/avif" srcset="${wideAvif}" />
      <source type="image/webp" srcset="${wideWebp}" />
      <img class="hero-art" src="${wideJpg}" width="1920" height="1200" fetchpriority="high" alt="Gold sand dunes. A walled path leads to a closed gate in a long wall, and one traveller has stopped in front of it." />
    </picture>
  </section>

  <section class="pay" aria-label="Real payments from the demo">
    ${payments}
    <p class="note">Real results from the testnet demo on 24 December 2026.</p>
  </section>

  <section id="ways">
    <h2><span>Three things</span> your agent's wallet needs</h2>
    <ul class="trio">
      ${card(dunes("terms", { prop: (g) => tablet(PANEL * 0.5, g(PANEL * 0.5) + 6) }), "Private limits", "Your approved merchants, limit per payment and budget stay with you. The agent and the public see only the payments it makes.")}
      ${card(dunes("proofs", { gate: "open", gateAt: 0.64, prop: () => key(PANEL * 0.2, 48, 1.1) }), "Proof-checked payments", "Every payment carries a zero-knowledge proof that it fits your rules. No proof, no payment.")}
      ${card(dunes("stop", { gate: "shut", gateAt: 0.62, walker: 1 }), "Owner control", "Pause, revoke or withdraw at any time. Set a recovery address in case you lose your key.")}
    </ul>
  </section>

  <section id="how" class="band">
    <h2><span>How it works,</span> from rule to receipt</h2>
    ${how}
  </section>

  <section id="try">
    <h2><span>Try it</span> yourself</h2>
    <ul class="trio plain">
      <li><h3>Run the start script</h3><p>Deploys your own testnet wallet, then runs the payments and refusals.</p><pre class="code" tabindex="0" aria-label="Start command"><code>scripts/start.sh</code></pre><a href="${REPOSITORY}" rel="noreferrer">Repository on GitHub</a></li>
      <li><h3>Watch a refusal</h3><p>Give an AI model a task and see it hit the limit. Needs an API key for a model.</p><pre class="code" tabindex="0" aria-label="AI demo command"><code>scripts/start.sh --ai</code></pre><a href="#pay" data-tab="1">See the recorded refusal</a></li>
      <li><h3>Verify a receipt</h3><p>Check a real payment against the ledger in your browser. No account needed.</p>${dunes("custody", { height: 96, prop: (g) => bowl(PANEL * 0.48, g(PANEL * 0.48) + 6, 0.8) })}<a href="${receipt}">Open the receipt</a></li>
    </ul>
  </section>

  <section id="proof" class="band split">
    <div>
      <h2><span>Proof</span> on chain</h2>
      ${rows([
        ["Wallet", contract(DEMO_WALLET)],
        ["Verifier", contract(DEMO_VERIFIER)],
        ["AI payments", `${tx(LEDGER_TX)}<br />${tx(FEES_TX)}`],
        ["Lifecycle test", "32 of 32 checks passed with real transactions on 22 December, on an earlier wallet running the same contract code."],
        ["Fee", "About 0.003 XLM a payment"],
      ])}
    </div>
    ${limitDrawing}
  </section>

  <section id="faq" class="split">
    <div>
      <h2><span>Common</span> questions</h2>
      <div class="faq-art">${dunes("faq", { height: 200, prop: (g) => watchtower(PANEL * 0.3, g(PANEL * 0.3) + 6, 1.15) + traveller(PANEL * 0.62, g(PANEL * 0.62) + 14, 62) })}</div>
    </div>
    <div class="faq">${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>
  </section>

  <section class="end">
    <h2>Let your agent pay inside limits only you can see</h2>
    <p>Reading a wallet needs no account.</p>
    <a class="btn dark" href="#/">Open dashboard</a>
    ${scene({ seed: "end", width: 1200, height: 200, gate: "open", gateAt: 0.8, walker: 0.9, sky: false })}
  </section>
</main>
<footer><span>RUA on Stellar testnet. Not audited. Apache License 2.0.</span><a href="${REPOSITORY}" rel="noreferrer">GitHub</a></footer>`;

function pick(set: Element, index: number, focus = false) {
  const buttons = Array.from(set.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  buttons.forEach((b, i) => {
    b.setAttribute("aria-selected", String(i === index));
    b.tabIndex = i === index ? 0 : -1;
    document.getElementById(b.getAttribute("aria-controls")!)!.hidden = i !== index;
  });
  if (focus) buttons[index]!.focus();
}

function wire(root: HTMLElement) {
  for (const set of Array.from(root.querySelectorAll(".tabset"))) {
    const buttons = Array.from(set.querySelectorAll('[role="tab"]'));
    buttons.forEach((b, i) => b.addEventListener("click", () => pick(set, i)));
    set.querySelector('[role="tablist"]')!.addEventListener("keydown", (ev) => {
      const at = buttons.indexOf(ev.target as Element);
      const last = buttons.length - 1;
      const next = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at ? at - 1 : last, Home: 0, End: last }[(ev as KeyboardEvent).key];
      if (next === undefined) return;
      ev.preventDefault();
      pick(set, next, true);
    });
  }
  root.querySelector("[data-tab]")!.addEventListener("click", () => pick(root.querySelector("#pay")!, 1));
}

let drawn = false;

export function show() {
  const root = document.getElementById("landing")!;
  if (!drawn) {
    root.innerHTML = page;
    wire(root);
    drawn = true;
  }
  document.title = "RUA: agent payments inside private limits";
  const id = location.hash.slice(1);
  if (id && id !== "home") document.getElementById(id)?.scrollIntoView();
  else window.scrollTo(0, 0);
}
