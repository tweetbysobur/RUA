/**
 * The landing page. Every claim here is in the main README, and every picture
 * is a screenshot of this dashboard reading testnet or a drawing of the protocol.
 */
import { DEMO_VERIFIER, DEMO_WALLET, REPOSITORY } from "../config";
import { mark } from "../ui/brand";
import { type Scene, bowl, key, scene, tablet, traveller, watchtower } from "../ui/scene";
import { gatehouse } from "./gate";
import phoneAvif from "./img/hero-phone.avif";
import phoneJpg from "./img/hero-phone.jpg";
import phoneWebp from "./img/hero-phone.webp";
import wideAvif from "./img/hero-wide.avif";
import wideJpg from "./img/hero-wide.jpg";
import wideWebp from "./img/hero-wide.webp";
import mandateShot from "./img/mandate.jpg";
import receiptShot from "./img/receipt.jpg";
import { pan, stage } from "./motion";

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

/** Each word is its own box, so a heading can rise word by word. */
const words = (text: string, from = 0) => text.split(" ").map((w, i) => `<span class="word" style="--i:${from + i}">${w}</span>`).join(" ");
/** A heading in two tones: how it starts, then the point. */
const title = (start: string, point: string) => `<h2><span>${words(start)}</span> ${words(point, start.split(" ").length)}</h2>`;

/** Tabs: buttons over panels. The marker is a gold copy of the row, cut to the open tab. wire() below makes them work. */
const tabs = (id: string, label: string, list: [string, string][]) => `
<div class="tabset" id="${id}">
  <div class="tablist" role="tablist" aria-label="${label}">${list
    .map(([name], i) => `<button type="button" role="tab" class="tab" id="${id}-tab-${i}" aria-controls="${id}-panel-${i}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}">${name}</button>`)
    .join("")}<div class="marker" aria-hidden="true">${list.map(([name]) => `<span class="tab">${name}</span>`).join("")}</div></div>
  ${list.map(([, body], i) => `<div role="tabpanel" id="${id}-panel-${i}" aria-labelledby="${id}-tab-${i}" tabindex="0"${i ? " hidden" : ""}>${body}</div>`).join("")}
</div>`;

const slip = (amount: string, what: string, stamp: string, refused: boolean, list: [string, string][]) => `
<div class="slip">
  <div class="slip-top"><strong>${amount} <small>XLM</small></strong><span class="stamp${refused ? " no" : ""}">${stamp}</span><p>${what}</p></div>
  ${rows(list)}
</div>`;
const payments = tabs("pay", "Payments from the demo", [
  ["Pay a shop", slip("0.2", "Live network fee data, picked by an AI model", "Proof checked", false, [["To", `<span class="mono">${SHOP}</span>`], ["Transaction", tx(FEES_TX)]])],
  ["Over the limit", slip("6", "A full network report, picked by the same model", "Refused", true, [["Why", "Over the private 5 XLM limit. The agent is told only that it was refused."], ["Transaction", "None. Nothing was sent."]])],
  ["Check a receipt", slip("0.2", "Payment number 3 under mandate #1", "On the ledger", false, [["Ledger", "6420662"], ["Network fee", "0.0026142 XLM"], ["Receipt", `<a href="${receipt}">Check it against the ledger</a>`]])],
]);

const PANEL = 300;
const dunes = (seed: string, rest: Partial<Scene>) => scene({ seed, width: PANEL, height: 200, ...rest });
/** A drawing with a wall in front of it, and the words on the wall. */
const wall = (act: string, art: string, title: string, text: string) => `<li class="walled" data-act="${act}">${art}<div class="stone"><h3>${title}</h3><p>${text}</p></div></li>`;

const steps = (list: [string, string][], proof: string) => `<div class="steps"><ol>${list.map(([lead, rest]) => `<li><b>${lead}</b><p>${rest}</p></li>`).join("")}</ol><div class="stage">${proof}</div></div>`;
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
  ["Set a mandate", steps([["Write the rules", "Approved merchants, a limit per payment, a total budget and an end time."], ["Keep them", "The rules stay in a file with you and your prover. Only a commitment goes on chain."], ["Sign once", "The mandate names one agent. You can pause or revoke it later."]], shot(mandateShot, "Mandate #1 in the dashboard: active, 0.6 XLM spent in 4 payments, and the agent's address"))],
  ["Agent pays", steps([["The agent picks", "A shop answers with an x402 price. In the demo an AI model decides what to buy."], ["Your prover answers", "It returns a proof if the payment fits the rules. If not, it says refused."], ["The contract checks", "It verifies the proof against its own record of spending, then pays. Each proof works once."]], aiRun)],
  ["Anyone checks", steps([["Open a payment", "The receipt shows the amount, the merchant, the mandate and the ledger."], ["Compare it", "The dashboard reads the ledger again and checks each line."], ["See what is missing", "The limit, the budget and the approved list are not there."]], shot(receiptShot, "Receipt for one testnet payment: network, fee, transaction, ledger, mandate and spending so far"))],
]);

/** Three real demo amounts drawn to scale against the private limit. */
const X0 = 20;
const PER_XLM = 50;
const WALL = X0 + 5 * PER_XLM;
const bricks = Array.from({ length: 17 }, (_, r) => `M${WALL} ${28 + r * 12}h18M${WALL + (r % 2 ? 6 : 12)} ${28 + r * 12}v12`).join("");
const sent = (y: number, xlm: number) => `<text x="${X0}" y="${y - 10}">${xlm} XLM, sent</text><rect class="sent" x="${X0}" y="${y}" width="${xlm * PER_XLM}" height="20" fill="#fff"/>`;
const limitDrawing = `<figure class="drawing" data-act="limit">
  <figcaption>The chain never sees the limit</figcaption>
  <svg viewBox="0 0 350 262" role="img" aria-labelledby="draw-title">
    <title id="draw-title">Three amounts to scale against a 5 XLM limit. 0.1 and 0.2 XLM fit far inside it and were sent. 6 XLM would pass the limit and was refused.</title>
    <path d="M${X0} 232h${6.4 * PER_XLM}" stroke="#fff" stroke-width="1.5"/>
    <g fill="#fff" font-size="14" font-weight="600">${sent(56, 0.1)}${sent(116, 0.2)}
    <text class="verdict" x="${X0}" y="166">6 XLM, refused</text>
    <rect class="refused" x="${X0}" y="176" width="${6 * PER_XLM}" height="20" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/>
    <g class="limit"><rect x="${WALL}" y="28" width="18" height="204" fill="#fff"/><path d="${bricks}" stroke="#a06b00" stroke-width="1.2"/></g>
    <text x="${WALL + 9}" y="252" text-anchor="middle">5 XLM limit</text><text x="${X0}" y="252">0</text></g>
  </svg>
  <p>Amounts from the testnet demo, to scale.</p>
</figure>`;

/** Words land one by one, then the wall goes up behind the last two. */
const headline = `${words("Let Your Agent Pay Inside")} <span class="wall"><span>Private Limits</span></span>`;

const faq: [string, string][] = [
  ["Is this real money?", "No. RUA runs on Stellar testnet, where XLM has no value. It has had no external audit, and both circuit setup contributions came from the builder, so do not use it for real funds."],
  ["Who can see my limits?", "You and the prover you run. The chain holds only a commitment. Everyone can see each payment's merchant and amount, the mandate it used and that mandate's running total. An agent can learn a little by trying different payments, so the prover limits and locks out repeated tries."],
  ["Where is the AI?", "It does the shopping. In the demo an AI model gets a task, reads a price list and decides what to buy. It never sees a key or your limits."],
  ["What stops a replay?", "Each proof is tied to one payment number, so the contract accepts it once. A transaction hash is public, so the agent also keeps a secret per payment, and the demo shop refuses a copied hash."],
  ["Can I stop my agent?", "Yes. Pause one mandate or the whole wallet, or revoke a mandate for good. You can also withdraw at any time."],
  ["What if someone steals the agent's key?", "The key alone cannot spend. Each payment also needs a proof from your prover, which has its own token. If both leak, payments still have to fit the mandate until you pause or revoke it."],
  ["What if I lose the owner key?", "A recovery address you set earlier can take over after a delay. If both keys are lost, the funds are stuck."],
];

/** Sand in front of the last gate, with a road up to it and the traveller on the road. This seed dips at the gate. */
const road = scene({
  seed: "gate312",
  width: 1200,
  height: 120,
  sky: false,
  prop: () => `<path d="M552 60C548 84 516 104 462 120H694C672 104 654 84 648 60Z" fill="#fdfbf4"/>${traveller(508, 106, 92)}`,
});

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
      <a class="btn" href="${demo}">See a live testnet wallet</a>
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
    ${title("Three things", "your agent's wallet needs")}
    <ul class="trio">
      ${wall("terms", dunes("terms", { prop: (g) => tablet(PANEL * 0.5, g(PANEL * 0.5) + 8, 1.5) }), "Private limits", "Your approved merchants, limit per payment and budget stay with you. The agent and the public see only the payments it makes.")}
      ${wall("proofs", dunes("proofs", { gate: "open", gateAt: 0.68, prop: () => key(PANEL * 0.2, 62, 1.3) }), "Proven payments", "Every payment carries a zero-knowledge proof that it fits your rules. No proof, no payment.")}
      ${wall("stop", dunes("stop", { gate: "shut", gateAt: 0.66, walker: 1 }), "Owner control", "Pause, revoke or withdraw at any time. Set a recovery address in case you lose your key.")}
    </ul>
  </section>

  <section id="how" class="band">
    ${title("How it works,", "from rule to receipt")}
    ${how}
  </section>

  <section id="try">
    ${title("Try it", "yourself")}
    <ul class="tries">
      <li class="big rise" data-act="type"><h3>Run the start script</h3><p>Deploys your own testnet wallet, then runs the payments and refusals.</p><pre class="code" tabindex="0" aria-label="Start command"><code>scripts/start.sh</code></pre><a href="${REPOSITORY}" rel="noreferrer">Repository on GitHub</a>${scene({ seed: "start", width: 600, height: 170, sky: false, prop: (g) => bowl(440, g(440) + 8, 1.7) })}</li>
      <li class="rise"><h3>Watch a refusal</h3><p>Give an AI model a task and see it hit the limit. Needs an API key for a model.</p><pre class="code" tabindex="0" aria-label="AI demo command"><code>scripts/start.sh --ai</code></pre><a href="#pay" data-tab="1">See the recorded refusal</a></li>
      <li class="rise"><h3>Verify a receipt</h3><p>Check a real payment against the ledger in your browser. No account needed.</p><a href="${receipt}">Open the receipt</a></li>
    </ul>
  </section>

  <section id="proof" class="band split">
    <div>
      ${title("Proof", "on chain")}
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
      ${title("Common", "questions")}
      <div class="faq-art">${dunes("faq", { height: 200, prop: (g) => watchtower(PANEL * 0.3, g(PANEL * 0.3) + 6, 1.15) + traveller(PANEL * 0.62, g(PANEL * 0.62) + 14, 62) })}</div>
    </div>
    <div class="faq">${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>
  </section>

  <section class="end">
    <h2>${words("Let your agent pay inside limits only you can see")}</h2>
    <p>Reading a wallet needs no account.</p>
    <div class="last">${gatehouse}<a class="btn" href="${demo}">Open a live wallet</a>${road}</div>
  </section>
</main>
<footer><span>RUA on Stellar testnet. Not audited. Apache License 2.0.</span><a href="${REPOSITORY}" rel="noreferrer">GitHub</a></footer>`;

/** Cuts the gold marker to the open tab. CSS moves it there. */
function cutMarker(set: Element) {
  const list = set.querySelector<HTMLElement>(".tablist")!;
  const tab = list.querySelector<HTMLElement>('[aria-selected="true"]')!;
  const right = list.clientWidth - tab.offsetLeft - tab.offsetWidth;
  const bottom = list.clientHeight - tab.offsetTop - tab.offsetHeight;
  list.querySelector<HTMLElement>(".marker")!.style.clipPath = `inset(${tab.offsetTop}px ${right}px ${bottom}px ${tab.offsetLeft}px round 999px)`;
}

/** Opens a tab. The pointer gets the glide. The keyboard changes tabs at once. */
function pick(set: Element, index: number, keys = false) {
  const buttons = Array.from(set.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const from = buttons.findIndex((b) => b.getAttribute("aria-selected") === "true");
  buttons.forEach((b, i) => {
    b.setAttribute("aria-selected", String(i === index));
    b.tabIndex = i === index ? 0 : -1;
    document.getElementById(b.getAttribute("aria-controls")!)!.hidden = i !== index;
  });
  set.classList.toggle("keys", keys);
  if (keys) buttons[index]!.focus();
  if (from === index) return;
  cutMarker(set);
  if (!keys) pan(document.getElementById(buttons[index]!.getAttribute("aria-controls")!)!, index > from);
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
    // Fonts arriving and screens turning both move the tabs.
    const sizes = new ResizeObserver(() => cutMarker(set));
    buttons.forEach((b) => sizes.observe(b));
  }
  root.querySelector("[data-tab]")!.addEventListener("click", () => pick(root.querySelector("#pay")!, 1));
}

let drawn = false;

export function show() {
  const root = document.getElementById("landing")!;
  // The opening plays once. Coming back from the dashboard shows the page as it is.
  root.classList.toggle("opening", !drawn);
  if (!drawn) {
    root.innerHTML = page;
    wire(root);
    stage(root);
    drawn = true;
  }
  document.title = "RUA: agent payments inside private limits";
  const id = location.hash.slice(1);
  const left = history.state?.left as number | undefined;
  if (left === undefined && id && id !== "home") document.getElementById(id)?.scrollIntoView();
  else window.scrollTo(0, left ?? 0);
}

export { shut } from "./gate";
