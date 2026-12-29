// The whole product in the browser, with real testnet transactions: sign in,
// create a wallet, add money, set rules, start an agent, let it buy, and see
// it refused. A stand-in replaces the wallet extension. It signs with an
// account this script makes and forgets. The key never enters the page.
// Needs: npm install --no-save playwright@1.66.1 axe-core@4.14.1
// Usage: node scripts/agent.mjs <preview-url> [screenshot-folder] [--ai]
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const args = process.argv.slice(2);
// With --ai the model on the site also shops, instead of the check on the total budget.
const ai = args.includes("--ai");
const [url, shots] = args.filter((a) => a !== "--ai");
const person = Keypair.random();
const browser = await chromium.launch();
let failed = 0;
const check = (ok, name, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1, reducedMotion: "reduce" });
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const errors = [];
const sent = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => sent.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ""}`));
await page.exposeFunction("__sign", (xdr) => {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  tx.sign(person);
  return tx.toXDR();
});
await page.addInitScript(([address, networkPassphrase]) => {
  window.freighter = true;
  window.addEventListener("message", async (e) => {
    if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
    const reply = { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: e.data.messageId, isConnected: true, isAllowed: true, publicKey: address, networkDetails: { network: "", networkPassphrase } };
    if (e.data.type === "SUBMIT_TRANSACTION") Object.assign(reply, { signedTransaction: await window.__sign(e.data.transactionXdr), signerAddress: address });
    window.postMessage(reply, window.location.origin);
  });
}, [person.publicKey(), Networks.TESTNET]);

// The first answer to each new transaction is lost after the network took it. Nothing may be paid twice.
const seen = new Set();
let dropped = 0;
if (!ai) await page.route("**/soroban-testnet.stellar.org/**", async (route) => {
  const body = route.request().postData() ?? "";
  if (!body.includes('"sendTransaction"') || seen.has(body.replace(/"id":[^,}]+/, ""))) return route.fallback();
  seen.add(body.replace(/"id":[^,}]+/, ""));
  await route.fetch();
  dropped++;
  return route.abort();
});

const text = (sel = "#main") => page.locator(sel).innerText();
const has = (words, ms = 90_000) => page.waitForFunction((w) => document.querySelector("#main")?.innerText.includes(w), words, { timeout: ms }).then(() => true, () => false);
const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : null);
const accessible = async (name) => {
  await page.evaluate(axe);
  const found = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes[0].target.join(" ")}`));
  check(found.length === 0, `axe ${name}`, found.join("; "));
};
const confirm = async () => {
  await page.waitForSelector("#review-go:not([disabled])");
  await page.locator("#review-go").click();
};
/** The last reply, once the agent is done. */
const ended = async (ms = 120_000) => {
  await page.waitForFunction(() => document.querySelector(".turn:last-child .reply") && !document.querySelector(".turn .doing"), null, { timeout: ms });
  return text(".turn:last-child .reply");
};
const ask = async (question) => {
  await page.waitForSelector(".send:not([disabled])");
  await page.fill("#ai-text", question);
  await page.keyboard.press("Enter");
};
const buy = async (name) => {
  const started = Date.now();
  await page.locator("#open-shelf").click();
  await page.locator(`[data-name="${name}"]`).click();
  const said = await ended();
  console.log(`      ${name}: ${((Date.now() - started) / 1000).toFixed(1)} s, ${said.split("\n")[0]}`);
  return said;
};
try {
  await page.goto(`${url}#/`);
  await page.locator("#sign-in").click();
  await page.getByText("Varial", { exact: true }).and(page.locator(":not(a)")).last().click();
  await page.locator("#create-wallet").click();
  await confirm();
  await page.waitForSelector("#add-money", { timeout: 90_000 });
  await page.locator("#add-money button").click();
  await confirm();
  check(await has("Set the rules"), "a new wallet leads to the rules");
  await page.waitForFunction(() => document.querySelector(".balance .amount")?.textContent === "10 XLM");
  check((await text("#review")).includes("Wallet balance: 10 XLM"), "adding money shows the new balance");
  await shot("1-two-steps");
  await page.getByRole("link", { name: "Set the rules" }).click();
  await page.waitForSelector("#start");
  await shot("2-rules");
  check((await page.inputValue("#s-limit")) === "" && (await page.inputValue("#s-budget")) === "", "the amounts start empty, so the owner chooses them");
  await page.fill("#s-limit", "9");
  await page.fill("#s-budget", "5");
  await page.locator("#start button").click();
  check(await has("cannot be above the total", 5000), "a limit above the total is refused before anything is sent");
  await page.fill("#s-limit", "1");
  await page.fill("#s-budget", ai ? "1.5" : "0.4");
  await page.fill("#s-limit", "0.3");
  await page.locator("#start button").click();
  await confirm();
  await page.waitForSelector("#open-shelf", { timeout: 90_000 });
  check(/#\/shop\/1$/.test(page.url()), "one signature starts the agent and opens its shop");
  check((await text("#wallet-balance")).includes("10 XLM"), "the balance is at the top of the other pages");
  await shot("3-agent-ready");

  const first = await buy("Network snapshot");
  if (!first.startsWith("Network snapshot bought")) throw new Error(first);
  check(first.startsWith("Network snapshot bought") && first.includes('"protocol"'), "the agent pays and gets the item", first.replace(/\s+/g, " ").slice(0, 160));
  const left = async (xlm) => {
    await page.waitForFunction((x) => document.querySelector(".left")?.textContent === x, `${xlm} XLM`).catch(() => {});
    return (await text(".left")) === `${xlm} XLM`;
  };
  check(await left(ai ? "1.4" : "0.3"), "the page shows what is left to spend");
  await shot("4-bought");
  const report = await buy("Full report");
  check(report.includes("over the per-payment limit") && report.includes("No money moved"), "an item over the payment limit is refused");
  await shot("5-refused");
  await accessible("a conversation");
  check((await buy("Fee prices")).startsWith("Fee prices bought"), "it buys again after a refusal");
  await left(ai ? "1.2" : "0.1");
  if (!ai) check((await buy("Fee prices")).includes("over the mandate budget"), "it stops at the total budget");

  if (ai) {
    await page.locator("#new-chat").click();
    await shot("6-welcome");
    // The two questions the README and the guide tell people to try.
    await ask("What is the latest ledger number?");
    const latest = await ended();
    check(/Network snapshot bought/.test(latest) && !/Fee prices bought/.test(latest), "the guide's first question buys one item", latest.replace(/\s+/g, " ").slice(0, 160));
    // In the same chat, so the AI must not pass off the first item as the report.
    await ask("What does the full network report say?");
    const full = await ended();
    check(/Full report refused/.test(full), "the guide's second question is refused", full.replace(/\s+/g, " ").slice(0, 160));
    await page.locator("#new-chat").click();
    await ask("What is the latest Stellar testnet ledger number, what is the median Soroban inclusion fee, and what does the full network report say?");
    if (shots) await page.waitForFunction(() => /bought/.test(document.querySelector("#thread")?.innerText ?? ""), null, { timeout: 90_000 }).then(() => shot("7-ai-busy"), () => {});
    const said = await ended(150_000);
    console.log(said.replace(/^/gm, "      "));
    check(said.includes("Network snapshot bought") && said.includes("Fee prices bought"), "the AI model buys what the task needs");
    check(said.includes("Full report refused"), "the AI model is refused what the rules do not allow");
    await shot("8-ai");
    await ask("Which protocol version was that?");
    const more = await ended();
    check(more.includes("30") && !more.includes("bought\n"), "a follow-up is answered from what it already bought", more.replace(/\s+/g, " ").slice(0, 120));
    await ask("what is my latest mandate");
    const mine = await ended();
    check(/mandate #?1/i.test(mine) && !/bought\n|refused/i.test(mine), "it answers a question about the owner's own mandate", mine.replace(/\s+/g, " ").slice(0, 200));
    await page.locator("#open-chats").click();
    check((await page.locator("[data-chat]").count()) === 3, "past chats are kept");
    await shot("8-chats");
    await page.locator("[data-chat]").last().click();
    check((await text("#thread")).includes("Buy Full report"), "a past chat opens again");
  }

  const before = (await text(".left")).split(" ")[0];
  await page.reload();
  await page.waitForSelector("#open-shelf");
  check(await left(before), "after a reload the agent and its rules are still here");
  await page.getByRole("link", { name: "Mandate #1" }).click();
  await page.locator("#m-pause").click();
  await confirm();
  await page.locator("#m-resume").waitFor();
  await shot("9-mandate");
  await page.getByRole("link", { name: "Send this agent shopping" }).click();
  await page.waitForSelector("#open-shelf");
  check((await buy("Network snapshot")).includes("paused or has ended"), "the contract refuses a paused mandate");

  if (!ai) {
    // Any amounts work as rules. The money in the wallet is a limit of its own.
    await page.locator("#sidebar").getByRole("link", { name: "Mandates" }).click();
    await page.getByRole("link", { name: "New mandate" }).click();
    await page.fill("#s-limit", "7.25");
    await page.fill("#s-budget", "123.4567891");
    await page.locator("#start button").click();
    check(await has("7.25 XLM at once and 123.4567891 XLM in total", 10_000), "the owner can set any amounts");
    await confirm();
    await page.waitForFunction(() => location.hash === "#/shop/2", null, { timeout: 90_000 });
    await page.waitForSelector("#open-shelf");
    check((await buy("Full report")).startsWith("Full report bought"), "6 XLM is paid when the rules allow it");
    check((await buy("Full report")).includes("does not hold enough"), "a wallet with too little money says so");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const talk = await fits();
  await shot("9-phone");
  await page.locator("#new-chat").click();
  check(talk && (await fits()), "nothing is wider than a phone");
  await shot("9-phone-welcome");
  await accessible("the shopper on a phone");
  await page.locator("#open-shelf").click();
  await shot("9-phone-prices");
  await accessible("the price list");
  await page.keyboard.press("Escape");
  await page.goto(`${page.url().split("#")[0]}#/mandates/new`);
  await page.waitForSelector("#start");
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "the rules form fits a phone");
  await shot("10-phone-rules");
  await page.goto(`${page.url().split("#")[0]}#/activity`);
  await page.goto(`${page.url().split("#")[0]}#/guide`);
  check((await page.locator('[data-fold="guide-browser"] .badge').count()) === 5, "the guide ticks the five steps that are done");
  await shot("11-guide");
  await page.locator("#tour").click();
  await page.locator("#tour-next").click();
  await page.waitForFunction(() => location.hash === "#/mandates/new" && !document.querySelector(".tour-light")?.hidden);
  await page.locator("#tour-next").click();
  await page.waitForFunction(() => location.hash === "#/shop" && !document.querySelector(".tour-light")?.hidden);
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot("12-owner-tour");
  await page.keyboard.press("Escape");
  check((await page.locator("dialog.tour").count()) === 0, "the owner can take the tour and leave it");
  await page.goto(`${page.url().split("#")[0]}#/activity`);
  await page.locator('a[href^="#/receipt/"]').first().click();
  check(await has("Every check passed", 30_000), "the receipt passes every check");

  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("rua.agents."))))[0]);
  check(kept.policy.salt.length === 64 && !sent.some((r) => r.includes(kept.policy.salt) || r.includes(kept.secret) || r.includes("per_payment_limit")), "the rules and the agent's key never left the browser", `${sent.length} requests read`);
  await page.goto(`${page.url().split("#")[0]}#/activity`);
  check(await has("Network snapshot", 60_000), "Payments names what was bought");
  await shot("13-payments");
  await page.locator('a[href^="#/receipt/"]').first().click();
  check(await has("Bought", 60_000), "the receipt names what was bought");
  await shot("14-receipt");
  if (!ai) check(dropped >= 7, "every transaction landed once although its first answer was lost", `${dropped} answers lost`);
  check(errors.length === 0, `no page errors ${errors.slice(0, 3).join("; ")}`);
} catch (err) {
  failed++;
  console.log(`FAIL  ${err.message.split("\n")[0]}\n${(await text().catch(() => "")).slice(0, 900)}`);
  await shot("failed")?.catch(() => {});
}
await browser.close();
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
