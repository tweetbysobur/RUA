/**
 * The landing page. Every claim here is in the main README, and every picture
 * is a screenshot of this dashboard reading testnet or a drawing of the protocol.
 */
import "../styles/landing.css";
import { DEMO_VERIFIER, DEMO_WALLET, REPOSITORY } from "../config";
import { mark } from "../ui/brand";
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

/** A payment within the mandate reaches the chain. One over the limit stops at the owner's prover. */
const limitDrawing = `<figure class="drawing">
  <svg viewBox="0 0 320 220" role="img" aria-labelledby="draw-title">
    <title id="draw-title">A 0.1 XLM payment passes the limit and reaches the chain. A 6 XLM request stops at the limit and is never sent.</title>
    <rect x="8" y="106" width="304" height="8" rx="4" fill="#d4a537" stroke="#16140f" stroke-width="1.5" />
    <path d="M84 196V34M72 46l12-14 12 14" stroke="#16140f" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M292 196v-62" stroke="#a8261b" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9" fill="none" />
    <path d="M278 122h28" stroke="#a8261b" stroke-width="4" stroke-linecap="round" />
    <g fill="#16140f" font-size="14" font-weight="600"><text x="104" y="42">0.1 XLM, sent</text><text x="160" y="160" fill="#a8261b">6 XLM, refused</text></g>
    <text x="200" y="99" fill="#16140f" font-size="12">5 XLM limit</text>
  </svg>
  <figcaption>From the testnet demo. The limit is private: the chain never sees the number.</figcaption>
</figure>`;

const page = `
<a class="skip" href="#content">Skip to content</a>
<header class="nav">
  <a class="brand" href="#home">${mark()}RUA</a>
  <nav aria-label="Page"><a href="#how">How it works</a><a href="#controls">Controls</a><a href="#developers">Developers</a><a href="#privacy">Privacy</a></nav>
  <a class="btn" href="#/">Open dashboard</a>
</header>
<main id="content" tabindex="-1">
  <section class="hero">
    <div class="hero-text">
      <h1>Let an agent pay, inside limits it cannot change.</h1>
      <p>A wallet on Stellar testnet. You set who an agent may pay, how much and until when, and the contract checks a zero-knowledge proof before money moves.</p>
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
      <li><h3>The owner writes a mandate</h3><p>Merchants, a limit per payment, a total budget and a time window. Only a commitment to them goes on chain.</p></li>
      <li><h3>The agent asks to pay</h3><p>A merchant answers with an x402 price. The agent checks the site against its own list, then asks the owner's prover.</p></li>
      <li><h3>The prover proves or refuses</h3><p>If the payment fits the private policy it returns a proof. If not, it answers "refused" and nothing is sent.</p></li>
      <li><h3>The wallet verifies, then pays</h3><p>The contract checks the proof against its own record of spending. Each proof works for one payment.</p></li>
    </ol>
  </section>

  <section class="split">
    ${limitDrawing}
    <div>
      <h2>A refusal costs nothing</h2>
      <p>A payment the mandate does not allow cannot be proven, so it never reaches the chain. The demo refuses a 6 XLM item above a 5 XLM limit and a merchant the mandate does not list.</p>
      <p>A transaction hash is public, so it cannot show who paid. The agent also keeps a secret per payment, and the demo shop refuses a copied hash.</p>
    </div>
  </section>

  <section id="controls" class="band">
    <h2>What the owner can do</h2>
    <div class="cards">
      ${figure(mandateShot, "Mandate detail: status, spent amount, agent address, owner, window and policy commitment", "Each mandate shows its agent, window, spending and status. The budget appears only after you load your own policy file.", 1140, 855)}
      ${figure(receiptShot, "Receipt details for one testnet payment: network, fee, transaction, ledger, mandate and reference", "Every payment has a receipt that is checked again against the ledger.", 1140, 855)}
    </div>
    <dl class="doc">
      <div><dt>Stop spending</dt><dd>Pause one mandate or the whole wallet. Revoke a mandate for good.</dd></div>
      <div><dt>Change terms</dt><dd>Move the end time or replace the private policy. Old proofs stop working.</dd></div>
      <div><dt>Keep custody</dt><dd>Withdraw at any time, hand ownership to a new address, or set a delayed recovery address.</dd></div>
      <div><dt>Watch</dt><dd>Alerts for bursts, large payments, new merchants and prover refusals. They inform and never block.</dd></div>
    </dl>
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
    <dl class="doc">
      <div><dt>Stays private</dt><dd>Approved merchants, the limit per payment, the budget and the task. The agent never sees them either.</dd></div>
      <div><dt>Visible on chain</dt><dd>Each payment's merchant and amount, the mandate it used and that mandate's running total.</dd></div>
      <div><dt>Can be probed</dt><dd>An agent holding a prover token can learn a little by trying merchants and amounts. Rate limits and lockout slow this down.</dd></div>
      <div><dt>Trusted setup</dt><dd>Both circuit contributions came from the builder's own environments, so they are not independent.</dd></div>
      <div><dt>Review status</dt><dd>No external audit. This is hackathon code on testnet and must not hold real money.</dd></div>
    </dl>
  </section>

  <section class="end">
    <h2>Look at a real wallet</h2>
    <p>Reading needs no account. Making changes needs the owner's key.</p>
    <div class="row"><a class="btn" href="${demo}">Open the testnet demo wallet</a></div>
    <dl class="doc">
      <div><dt>Wallet</dt><dd><a class="mono" href="${contract(DEMO_WALLET)}" rel="noreferrer">${DEMO_WALLET}</a></dd></div>
      <div><dt>Verifier</dt><dd><a class="mono" href="${contract(DEMO_VERIFIER)}" rel="noreferrer">${DEMO_VERIFIER}</a></dd></div>
    </dl>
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
