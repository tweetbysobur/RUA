/** The guide: the steps to run RUA in the browser, the commands to run it on a computer, and who does what. */
import { FIXED_WALLET, REPOSITORY } from "../config";
import { badge, panel } from "../ui/components";
import { isOwner, keptFor, state } from "./state";
import { title } from "./views";

interface Step {
  name: string;
  text: string;
  link?: [string, string];
  done?: boolean;
}

const site = (url: string, name: string) => `<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`;

/** Each tick is read from the ledger or from this browser. None is remembered. */
function browserSteps(): Step[] {
  const own = isOwner();
  const mine = own ? state.mandates.filter((m) => keptFor(m)) : [];
  const agent = mine.length > 0;
  const paid = mine.some((m) => m.nonce > 0n);
  return [
    { name: "Sign in", text: `Get a free Stellar wallet. ${site("https://varialwallet.com", "Varial")} is a browser extension: set it to Testnet. ${site("https://albedo.link", "Albedo")} needs no extension, but allow its pop-up window. Then press Sign in and choose yours.`, link: state.ownerAddress || FIXED_WALLET ? undefined : [`${location.pathname}#/`, "Open the sign in page"], done: Boolean(state.ownerAddress) },
    { name: "Create your wallet", text: "Press Create my wallet, then Confirm in wallet, and sign. A new account gets free testnet XLM first.", done: own },
    { name: "Add money", text: "Enter any amount you like and press Add money. Then press Confirm in wallet and sign.", link: ["#/", "Open Overview"], done: own && (state.status!.balance > 0n || paid) },
    { name: "Set the rules and start your agent", text: "You choose the amounts: the most for one payment, and the most in total. The form shows what the shop charges. Press Start my agent, then Confirm in wallet, and sign once.", link: ["#/mandates/new", "Set the rules"], done: agent },
    { name: "Ask your agent something", text: "Ask: What is the latest ledger number? It buys the answer for 0.1 XLM. You do not sign, because your rules already allow it.", link: ["#/shop", "Open the AI shopper"], done: paid },
    { name: "Watch it get refused", text: "Ask: What does the full network report say? The report costs 6 XLM. If that is over your limit, it is refused, and the model may buy a cheaper item instead. If your limit allows it, your agent buys it.", link: ["#/shop", "Open the AI shopper"] },
    { name: "Check the payment yourself", text: "Press Check next to a payment. The page compares it with the public ledger, line by line.", link: ["#/activity", "Open Payments"] },
    { name: "Stop it when you want", text: "Pause all agent payments on Overview, or take your money out under Security.", link: ["#/security", "Open Security"] },
  ];
}

const code = (text: string) => `<div class="copy"><pre tabindex="0" aria-label="Command"><code>${text}</code></pre><button type="button" class="ghost small" data-copy>Copy</button></div>`;
const doc = (path: string, text: string) => `<a href="${REPOSITORY}/blob/main/${path}" target="_blank" rel="noreferrer">${text}</a>`;

export function guideView(): string {
  return `${title("How to use RUA", "", `<button id="tour" type="button">Take the tour</button>`)}
  ${panel({
    id: "guide-browser",
    icon: "steps",
    title: "Run it in your browser",
    aside: "Nothing to install",
    body: `<ol class="first-steps pad">${browserSteps()
      .map((s) => `<li><h3>${s.name}${s.done ? badge("ok", "Done") : ""}</h3><p class="note">${s.text}</p>${s.link ? `<a href="${s.link[0]}">${s.link[1]}</a>` : ""}</li>`)
      .join("")}</ol>`,
  })}
  ${panel({
    id: "guide-who",
    icon: "agent",
    title: "Where the agent and the proof are",
    body: `<dl class="doc pad">
    <div><dt>AI model</dt><dd>Reads your question, the price list and what the ledger shows about your wallet. It picks what to buy. It never sees your rules or a key.</dd></div>
    <div><dt>Your agent</dt><dd>Runs in this browser with a key of its own. It asks for a proof, then pays.</dd></div>
    <div><dt>Your prover</dt><dd>Also runs in this browser. It knows your rules, and makes a zero-knowledge proof only if a payment fits them.</dd></div>
    <div><dt>Wallet contract</dt><dd>Holds the money on Stellar testnet. It checks the proof before it pays, and never learns the rules.</dd></div></dl>`,
  })}
  ${panel({
    id: "guide-computer",
    icon: "settings",
    title: "Run it on your computer",
    aside: "Mac or Linux",
    body: `<ol class="first-steps pad">
    <li><h3>Get the tools</h3><p class="note">Rust, Node.js, the Stellar CLI and a C compiler. ${doc("README.md#step-4-run-an-agent-on-your-computer", "See the versions and how to get them")}</p></li>
    <li><h3>Start the demo</h3><p class="note">It makes a new wallet, fills it with free testnet XLM and sends a demo agent to shop.</p>${code("git clone https://github.com/tweetbysobur/RUA.git\ncd RUA\nscripts/start.sh")}</li>
    <li><h3>Open that wallet here</h3><p class="note">The script ends with a command for your own dashboard. Copy it, run it, and open http://localhost:5173</p></li>
    <li><h3>Let an AI model shop</h3><p class="note">First copy agent/ai.env.example to agent/ai.env and write your model's key in it.</p>${code("scripts/start.sh --ai")}</li>
    <li><h3>Use your own agent and shops</h3><p class="note">${doc("docs/your-own-agent.md", "Write your own rules and pay from your own code")}</p></li></ol>`,
  })}
  <p class="note">Something does not work? ${doc("README.md#if-something-does-not-work", "Find the message you see")}</p>`;
}

export function wireGuide(tour: () => void) {
  document.getElementById("tour")?.addEventListener("click", tour);
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) =>
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.parentElement!.querySelector("code")!.textContent!);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select it to copy";
      }
      setTimeout(() => (button.textContent = "Copy"), 2000);
    }),
  );
}
