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
const contract = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;

const figure = (src: string, alt: string, caption: string, width: number, height: number) =>
  `<figure class="shot"><a href="${demo}" aria-label="Open the testnet demo wallet"><img src="${src}" alt="${alt}" width="${width}" height="${height}" loading="lazy" /></a><figcaption>${caption}</figcaption></figure>`;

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

/** The four steps share one landscape, so the panels join into one road. */
const PANEL = 300;
const panel = (i: number, rest: Partial<Scene>) => scene({ seed: "rua-road", width: PANEL, height: 190, offset: i * PANEL, ...rest });
const steps = [
  panel(0, { prop: (g) => tablet(PANEL * 0.5, g(PANEL * 0.5) + 8, 1.15) }),
  panel(1, { prop: (g) => traveller(PANEL * 0.42, g(PANEL * 0.42) + 12, 74) + coin(PANEL * 0.7, g(PANEL * 0.7) - 34, 15) }),
  panel(2, { gate: "shut", gateAt: 0.5, prop: () => key(PANEL * 0.16, 62, 1.1) }),
  panel(3, { gate: "open", gateAt: 0.5, walker: 0.8 }),
];
const control = (art: string, title: string, text: string) => `<li>${art}<h3>${title}</h3><p>${text}</p></li>`;
const dunes = (seed: string, rest: Partial<Scene>) => scene({ seed, width: PANEL, height: 150, ...rest });

/** Words land one by one, then the wall goes up behind the last two. */
const headline =
  "Let Your Agent Pay Inside".split(" ").map((w, i) => `<span class="word" style="--i:${i}">${w}</span>`).join(" ") +
  ` <span class="wall"><span>Private Limits</span></span>`;

const faq: [string, string][] = [
  ["What is a mandate?", "Permission for one agent to spend from your wallet. It sets which merchants the agent may pay, the most it may pay at once, a total budget and an end time."],
  ["Why not keep the limits in the contract?", "Anyone can read contract storage, so your vendor list and budget would be public. RUA stores only a commitment on chain, and a proof shows that each payment fits it."],
  ["Where is the AI?", "It does the shopping. In the demo an AI model gets a task, reads a price list and decides what to buy. It never sees your limits. When it picks something over them, your prover refuses and no money moves."],
  ["What does the agent see?", "Its own mandate number and a proof or the word \"refused\". It is never told which rule failed, though it can learn a little by trying different payments."],
  ["What if someone steals the agent's key?", "The key alone cannot spend. Each payment also needs a proof from your prover, which has its own token. If both leak, payments still have to fit the mandate until you pause or revoke it."],
  ["What if the prover is offline?", "The agent cannot pay until it is back. Your funds stay in the wallet, and you can still withdraw with the owner key."],
  ["What if I lose the owner key?", "A recovery address you set earlier can take over after a delay. If both keys are lost, the funds are stuck."],
  ["Can I use it with real money?", "No. It runs on Stellar testnet and has had no external audit."],
  ["Can I try it without a wallet?", `Yes. <a href="${demo}">Open the demo wallet</a> to read its mandates and payments and check any receipt against the ledger. You need the owner's key only to make changes.`],
];

const page = `
<a class="skip" href="#content">Skip to content</a>
<header class="nav">
  <a class="brand" href="#home">${mark()}RUA</a>
  <nav aria-label="Page"><a href="#how">How it works</a><a href="#controls">Controls</a><a href="#developers">Developers</a><a href="#privacy">Privacy</a><a href="#faq">FAQ</a></nav>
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

  <section id="how" class="band">
    <h2>How a payment is decided</h2>
    <ol class="flow">
      <li>${steps[0]}<h3>The owner writes a mandate</h3><p>Merchants, a limit per payment, a total budget and a time window. Only a commitment to them goes on chain.</p></li>
      <li>${steps[1]}<h3>The agent asks to pay</h3><p>A merchant answers with an x402 price. The agent checks the site against its own list, then asks the owner's prover.</p></li>
      <li>${steps[2]}<h3>The prover proves or refuses</h3><p>If the payment fits the private policy it returns a proof. If not, it answers "refused" and nothing is sent.</p></li>
      <li>${steps[3]}<h3>The wallet verifies, then pays</h3><p>The contract checks the proof against its own record of spending. Each proof works for one payment.</p></li>
    </ol>
  </section>

  <section class="split">
    ${limitDrawing}
    <div>
      <h2>A refusal costs nothing</h2>
      <p>A payment the mandate does not allow cannot be proven, so it never reaches the chain. The demo also refuses a merchant the mandate does not list.</p>
      <p>A transaction hash is public, so it cannot show who paid. The agent also keeps a secret per payment, and the demo shop refuses a copied hash.</p>
    </div>
  </section>

  <section id="controls" class="band">
    <h2>What the owner can do</h2>
    <div class="cards">
      ${figure(mandateShot, "Mandate detail: status, spent amount, agent address, owner, window and policy commitment", "Each mandate shows its agent, window, spending and status. The budget appears only after you load your own policy file.", 1140, 855)}
      ${figure(receiptShot, "Receipt details for one testnet payment: network, fee, transaction, ledger, mandate and reference", "Every payment has a receipt that is checked again against the ledger.", 1140, 855)}
    </div>
    <ul class="controls">
      ${control(dunes("stop", { gate: "shut", gateAt: 0.62, walker: 1 }), "Stop spending", "Pause one mandate or the whole wallet. Revoke a mandate for good.")}
      ${control(dunes("terms", { prop: (g) => tablet(PANEL * 0.5, g(PANEL * 0.5) + 6) }), "Change terms", "Move the end time or replace the private policy. Old proofs stop working.")}
      ${control(dunes("custody", { prop: (g) => bowl(PANEL * 0.48, g(PANEL * 0.48) + 6, 1.2) }), "Keep custody", "Withdraw at any time, hand ownership to a new address, or set a delayed recovery address.")}
      ${control(dunes("watch", { prop: (g) => watchtower(PANEL * 0.48, g(PANEL * 0.48) + 6) }), "Watch", "Alerts for bursts, large payments, new merchants and prover refusals. They inform and never block.")}
    </ul>
  </section>

  <section id="developers" class="split">
    <div>
      <h2>Built for agent developers</h2>
      <p>Payments follow x402 v2 with the <code>rua-zk</code> scheme. The wallet pays by contract call, so the merchant checks the transaction itself. The repository has the agent, the owner's prover, a demo merchant and the receipt checker.</p>
      <p><a href="${REPOSITORY}" rel="noreferrer">Repository on GitHub</a></p>
    </div>
    <pre class="code" tabindex="0" aria-label="Commands"><code># testnet demo, from the repository root
scripts/start.sh

cd agent
npm run prover      # owner's policy prover
npm run merchant    # demo merchant
npm run agent -- fetch http://localhost:4021/fees</code></pre>
  </section>

  <section id="privacy" class="band">
    <h2>What is private, and what is not</h2>
    <div class="sides">
      <div class="behind"><h3>Stays private</h3><ul><li>Approved merchants</li><li>Limit per payment</li><li>Budget</li><li>Task</li></ul><p>The agent never sees these either.</p></div>
      <div class="front"><h3>Visible on chain</h3><ul><li>Merchant and amount of each payment</li><li>The mandate it used</li><li>That mandate's running total</li></ul></div>
    </div>
    <dl class="doc">
      <div><dt>Can be probed</dt><dd>An agent holding a prover token can learn a little by trying merchants and amounts. Rate limits and lockout slow this down.</dd></div>
      <div><dt>Trusted setup</dt><dd>Both circuit contributions came from the builder's own environments, so they are not independent.</dd></div>
      <div><dt>Review status</dt><dd>No external audit. This is hackathon code on testnet and must not hold real money.</dd></div>
    </dl>
  </section>

  <section id="faq" class="split">
    <div>
      <h2>Questions</h2>
      <div class="faq-art">${dunes("faq", { height: 200, prop: (g) => watchtower(PANEL * 0.3, g(PANEL * 0.3) + 6, 1.15) + traveller(PANEL * 0.62, g(PANEL * 0.62) + 14, 62) })}</div>
    </div>
    <div class="faq">${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>
  </section>

  <section class="end">
    <h2>Look at a real wallet</h2>
    <p>Reading needs no account. Making changes needs the owner's key.</p>
    <div class="row"><a class="btn" href="${demo}">Open the testnet demo wallet</a></div>
    <dl class="doc">
      <div><dt>Wallet</dt><dd><a class="mono" href="${contract(DEMO_WALLET)}" rel="noreferrer">${DEMO_WALLET}</a></dd></div>
      <div><dt>Verifier</dt><dd><a class="mono" href="${contract(DEMO_VERIFIER)}" rel="noreferrer">${DEMO_VERIFIER}</a></dd></div>
    </dl>
    ${scene({ seed: "end", width: 1200, height: 200, gate: "open", gateAt: 0.8, walker: 0.9, sky: false })}
  </section>
</main>
<footer>RUA on Stellar testnet. Apache License 2.0.</footer>`;

let drawn = false;

export function show() {
  const root = document.getElementById("landing")!;
  if (!drawn) {
    root.innerHTML = page;
    drawn = true;
  }
  document.title = "RUA: agent payments inside private limits";
  const id = location.hash.slice(1);
  if (id && id !== "home") document.getElementById(id)?.scrollIntoView();
  else window.scrollTo(0, 0);
}
