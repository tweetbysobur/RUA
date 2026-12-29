// The Security and Alerts pages with real testnet transactions: a new owner is
// proposed and accepts, a recovery is set, started, cancelled, started again
// and, with --wait, finished after its ten minutes. Three accounts, each in a
// browser of its own, that this script makes and forgets.
// Needs: npm install --no-save playwright@1.66.1
// Usage: node scripts/security.mjs <preview-url> [screenshot-folder] [--wait]
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const wait = args.includes("--wait");
const [url, shots] = args.filter((a) => a !== "--wait");
const browser = await chromium.launch();
const errors = [];
let failed = 0;
const check = (ok, name, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

async function someone() {
  const person = Keypair.random();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1, reducedMotion: "reduce" })).newPage();
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => errors.push(e.message));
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
      if (e.data.type === "SUBMIT_TRANSACTION") {
        const signed = await window.__sign(e.data.transactionXdr);
        Object.assign(reply, signed ? { signedTransaction: signed, signerAddress: address } : { apiError: { code: -4, message: "User declined access" } });
      }
      window.postMessage(reply, window.location.origin);
    });
  }, [person.publicKey(), Networks.TESTNET]);
  return { page, address: person.publicKey() };
}
const has = (page, words, ms = 90_000) => page.waitForFunction((w) => document.querySelector("#main")?.innerText.includes(w), words, { timeout: ms }).then(() => true, () => false);
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : null);
const signIn = async (page, button) => {
  await page.locator(button).click();
  // The kit lists Freighter under its current name, Varial.
  await page.getByText("Varial", { exact: true }).and(page.locator(":not(a)")).last().click();
};
/** Presses a button, confirms the review, and waits for the ledger. */
const send = async (page, name, press) => {
  await press();
  await page.waitForSelector("#review-go:not([disabled])");
  await page.locator("#review-go").click();
  await page.waitForFunction(() => /Done, confirmed|Failed/.test(document.querySelector("#review")?.innerText ?? ""), null, { timeout: 120_000 }).catch(() => {});
  const said = await page.locator("#review").innerText().catch(() => "");
  check(said.includes("Done, confirmed"), name, said.match(/[0-9a-f]{64}/)?.[0] ?? said.slice(-200));
};
const show = async (page, wallet, to) => {
  await page.goto(`${url}?wallet=${wallet}#/${to}`);
  await page.reload();
  await page.waitForSelector("#wallet-line:not([hidden])");
};
const unfold = (page, id) => page.evaluate((d) => { const el = document.querySelector(`[data-fold="${d}"]`); if (el && "open" in el) el.open = true; }, id);

const [first, next, helper] = await Promise.all([someone(), someone(), someone()]);
await first.page.goto(`${url}#/`);
await signIn(first.page, "#sign-in");
await first.page.waitForSelector("#create-wallet");
await first.page.locator("#create-wallet").click();
await first.page.waitForSelector("#review-go:not([disabled])");
await first.page.locator("#review-go").click();
check(await has(first.page, "Two steps before your agent can pay", 120_000), "a wallet is made");
const wallet = new URL(first.page.url()).searchParams.get("wallet");
console.log(`      wallet ${wallet}`);

// ----- Change the owner -----
await show(first.page, wallet, "security");
await unfold(first.page, "ownership");
await first.page.fill("#propose-owner", "GABC");
await first.page.locator("#propose button").click();
check(await has(first.page, "A Stellar account address starts with G", 5_000), "a wrong address is refused before any signature");
await first.page.fill("#propose-owner", next.address);
await send(first.page, "the owner proposes a new owner", () => first.page.locator("#propose button").click());
check(await first.page.locator("#propose").count() === 1, "the old owner stays the owner until the new one accepts");
await Promise.all([next, helper].map(async ({ page }) => {
  await show(page, wallet, "security");
  await signIn(page, "#connect");
}));
await next.page.waitForSelector("#accept-owner");
await shot(next.page, "sec-accept");
await send(next.page, "the new owner accepts", () => next.page.locator("#accept-owner").first().click());
await next.page.waitForSelector("#propose", { state: "attached" });
await show(first.page, wallet, "security");
check((await first.page.locator("#propose").count()) === 0, "the old owner has no controls left");

// ----- Recovery -----
await unfold(next.page, "ownership");
await next.page.fill("#recovery-address", helper.address);
await next.page.fill("#recovery-minutes", "5");
await next.page.locator("#recovery button").click();
check(await has(next.page, "at least 10 minutes", 5_000), "a delay under 10 minutes is refused");
await next.page.fill("#recovery-minutes", "10");
await send(next.page, "the owner sets a recovery address", () => next.page.locator("#recovery button").click());
await show(helper.page, wallet, "security");
await helper.page.waitForSelector("#start-recovery");
check((await helper.page.locator("#withdraw, #propose").count()) === 0, "the recovery address can only recover");
await shot(helper.page, "sec-recover");
await send(helper.page, "the recovery address starts a recovery", () => helper.page.locator("#start-recovery button").click());
await helper.page.waitForSelector("#finish-recovery");
check(await helper.page.locator("#finish-recovery").isDisabled(), "it cannot finish before the delay");
await show(next.page, wallet, "");
check(await has(next.page, "Agent payments paused"), "agent payments are paused");
await show(next.page, wallet, "alerts");
check(await has(next.page, "Someone started a recovery of this wallet"), "the owner gets an alert");
await shot(next.page, "sec-alerts");
await show(next.page, wallet, "security");
await unfold(next.page, "ownership");
await send(next.page, "the owner cancels it", () => next.page.locator("#cancel-recovery").click());
await show(next.page, wallet, "alerts");
check(await has(next.page, "It was cancelled"), "the alert says it was cancelled");
await show(next.page, wallet, "");
await send(next.page, "the owner resumes agent payments", () => next.page.locator("#toggle-pause").click());

if (wait) {
  await show(helper.page, wallet, "security");
  await send(helper.page, "a second recovery starts", () => helper.page.locator("#start-recovery button").click());
  console.log("      waiting ten minutes for the delay");
  await new Promise((r) => setTimeout(r, 625_000));
  await show(helper.page, wallet, "security");
  await send(helper.page, "it finishes after the delay", () => helper.page.locator("#finish-recovery").click());
  check(await helper.page.waitForSelector("#withdraw", { state: "attached" }).then(() => true, () => false), "the recovery address is the owner now");
  await show(next.page, wallet, "security");
  check((await next.page.locator("#withdraw").count()) === 0, "the owner before it has no controls left");
  await shot(helper.page, "sec-recovered");
}
check(errors.length === 0, "no page errors", errors.slice(0, 3).join("; "));
await browser.close();
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
