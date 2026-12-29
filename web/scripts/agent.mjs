// The whole product in the browser, with real testnet transactions: sign in,
// create a wallet, add money, set rules, start an agent, let it buy, and see
// it refused. A stand-in replaces the wallet extension. It signs with an
// account this script makes and forgets. The key never enters the page.
// Needs: npm install --no-save playwright@1.66.1
// Usage: node scripts/agent.mjs <preview-url> [screenshot-folder] [--ai]
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium } from "playwright";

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

const text = (sel = "#main") => page.locator(sel).innerText();
const has = (words, ms = 90_000) => page.waitForFunction((w) => document.querySelector("#main")?.innerText.includes(w), words, { timeout: ms }).then(() => true, () => false);
const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : null);
const confirm = async () => {
  await page.waitForSelector("#review-go:not([disabled])");
  await page.locator("#review-go").click();
};
const buy = async (name) => {
  const started = Date.now();
  await page.locator(`[data-name="${name}"]`).click();
  await page.waitForFunction((n) => new RegExp(`${n} (bought|refused|not bought)`).test(document.querySelector("#run")?.innerText ?? ""), name, { timeout: 120_000 });
  const said = await text("#run");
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
  await shot("1-two-steps");
  await page.getByRole("link", { name: "Set the rules" }).click();
  await page.waitForSelector("#start");
  await shot("2-rules");
  await page.fill("#s-limit", "9");
  await page.locator("#start button").click();
  check(await has("cannot be above the total", 5000), "a limit above the total is refused before anything is sent");
  await page.fill("#s-limit", "1");
  await page.fill("#s-budget", ai ? "0.7" : "0.4");
  await page.fill("#s-limit", "0.3");
  await page.locator("#start button").click();
  await confirm();
  await page.waitForSelector("[data-buy]", { timeout: 90_000 });
  check(/#\/shop\/1$/.test(page.url()), "one signature starts the agent and opens its shop");
  await shot("3-agent-ready");

  const first = await buy("Network snapshot");
  if (!first.startsWith("Network snapshot bought")) throw new Error(first);
  check(first.startsWith("Network snapshot bought") && first.includes('"protocol"'), "the agent pays and gets the item", first.replace(/\s+/g, " ").slice(0, 160));
  const left = async (xlm) => {
    await page.waitForFunction((x) => document.querySelector(".head .amount")?.textContent === x, `${xlm} XLM`).catch(() => {});
    return (await text(".head .amount")) === `${xlm} XLM`;
  };
  check(await left(ai ? "0.6" : "0.3"), "the page shows what is left to spend");
  await shot("4-bought");
  const report = await buy("Full report");
  check(report.includes("over the per-payment limit") && report.includes("No transaction was sent"), "an item over the payment limit is refused");
  await shot("5-refused");
  check((await buy("Fee prices")).startsWith("Fee prices bought"), "it buys again after a refusal");
  await left(ai ? "0.4" : "0.1");
  if (!ai) check((await buy("Fee prices")).includes("over the mandate budget"), "it stops at the total budget");

  if (ai) {
    await page.waitForSelector("#ai-task button:not([disabled])");
    await page.locator("#ai-task button").click();
    if (shots) await page.waitForFunction(() => /bought/.test(document.querySelector("#run")?.innerText ?? ""), null, { timeout: 90_000 }).then(() => shot("7-ai-busy"), () => {});
    await page.waitForFunction(() => /What it says|The AI stopped/.test(document.querySelector("#run")?.innerText ?? ""), null, { timeout: 150_000 });
    const said = await text("#run");
    console.log(said.replace(/^/gm, "      "));
    check(said.includes("Network snapshot bought") && said.includes("Fee prices bought"), "the AI model buys what the task needs");
    check(said.includes("Full report refused"), "the AI model is refused what the rules do not allow");
    await shot("8-ai");
  }

  await page.reload();
  await page.waitForSelector("[data-buy]");
  check(await left("0.1"), "after a reload the agent and its rules are still here");
  await page.getByRole("link", { name: "Mandate #1" }).click();
  await page.locator("#m-pause").click();
  await confirm();
  await page.locator("#m-resume").waitFor();
  await shot("9-mandate");
  await page.getByRole("link", { name: "Send this agent shopping" }).click();
  await page.waitForSelector("[data-buy]");
  check((await buy("Network snapshot")).includes("paused or has ended"), "the contract refuses a paused mandate");

  await page.setViewportSize({ width: 390, height: 844 });
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "nothing is wider than a phone");
  await shot("6-phone");
  await page.goto(`${page.url().split("#")[0]}#/mandates/new`);
  await page.waitForSelector("#start");
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "the rules form fits a phone");
  await shot("10-phone-rules");
  await page.goto(`${page.url().split("#")[0]}#/activity`);
  await page.locator('a[href^="#/receipt/"]').first().click();
  check(await has("Every check passed", 30_000), "the receipt passes every check");

  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("rua.agents."))))[0]);
  check(kept.policy.salt.length === 64 && !sent.some((r) => r.includes(kept.policy.salt) || r.includes(kept.secret) || r.includes("per_payment_limit")), "the rules and the agent's key never left the browser", `${sent.length} requests read`);
  check(errors.length === 0, `no page errors ${errors.slice(0, 3).join("; ")}`);
} catch (err) {
  failed++;
  console.log(`FAIL  ${err.message.split("\n")[0]}\n${(await text().catch(() => "")).slice(0, 900)}`);
  await shot("failed")?.catch(() => {});
}
await browser.close();
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
