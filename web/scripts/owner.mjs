// Owner buttons with real signatures and real testnet transactions. A stand-in
// for the browser wallet passes each transaction to this script, which signs it
// with the owner's testnet key. The key never enters the page.
// Pauses and resumes the wallet, creates and revokes a mandate, withdraws 1 of the wallet's token.
// Needs: npm install --no-save playwright@1.66.1
// Usage: OWNER_SECRET=$(stellar keys secret rua-owner) node scripts/owner.mjs <preview-url> <wallet-id>
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium } from "playwright";

const [url, wallet] = process.argv.slice(2);
const owner = Keypair.fromSecret(process.env.OWNER_SECRET ?? "");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let failed = 0;
const check = (ok, name) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
};

await page.exposeFunction("__sign", (xdr) => {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  tx.sign(owner);
  return tx.toXDR();
});
await page.addInitScript((address) => {
  window.freighter = true;
  window.addEventListener("message", async (e) => {
    if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
    const reply = { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: e.data.messageId, isConnected: true, isAllowed: true, publicKey: address, network: "TESTNET", networkPassphrase: "Test SDF Network ; September 2015", networkDetails: { network: "TESTNET", networkPassphrase: "Test SDF Network ; September 2015" } };
    if (e.data.type === "SUBMIT_TRANSACTION") Object.assign(reply, { signedTransaction: await window.__sign(e.data.transactionXdr), signerAddress: address });
    window.postMessage(reply, window.location.origin);
  });
}, owner.publicKey());

await page.goto(`${url}?wallet=${wallet}#/`);
await page.waitForSelector("#wallet-line:not([hidden])", { timeout: 60_000 });
await page.locator("#connect").click();
// The kit lists the Freighter module under its current name, Varial.
await page.getByText("Varial", { exact: true }).click();
await page.waitForSelector("#toggle-pause", { timeout: 30_000 });

/** Open the review step, sign, and wait for the ledger. */
async function act(hash, name, press) {
  await page.evaluate((h) => (location.hash = `#/${h}`), hash);
  await page.waitForTimeout(400);
  await press();
  await page.waitForSelector("#review-go:not([disabled])", { timeout: 60_000 });
  await page.locator("#review-go").click();
  await page.waitForFunction(() => /Done, confirmed|Failed|cancelled/.test(document.querySelector("#review")?.textContent ?? ""), null, { timeout: 90_000 });
  const text = await page.locator("#review").textContent();
  check(text.includes("Done, confirmed by the ledger"), `${name}: ${text.match(/[0-9a-f]{64}/)?.[0] ?? text.slice(-160)}`);
  await page.waitForTimeout(3_000);
}
const shows = async (hash, text, name) => {
  await page.evaluate((h) => (location.hash = `#/${h}`), hash);
  const ok = await page.waitForFunction((t) => document.querySelector("#view").textContent.includes(t), text, { timeout: 30_000 }).then(() => true, () => false);
  check(ok, name);
};

await act("", "pause all payments", () => page.locator("#toggle-pause").click());
await shows("", "Agent payments paused by owner", "the dashboard shows the wallet as paused");
await act("", "resume payments", () => page.locator("#toggle-pause").click());
await shows("", "Agent payments allowed", "the dashboard shows payments allowed again");

const local = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 16);
const before = await page.evaluate(() => document.querySelectorAll('#view a[href^="#/mandates/"]').length);
await act("mandates/new", "create a mandate", async () => {
  await page.evaluate(() => (document.querySelector("#create").closest("details").open = true));
  await page.fill("#c-agent", Keypair.random().publicKey());
  await page.fill("#c-commitment", `${"0".repeat(63)}1`);
  await page.fill("#c-from", local(-1));
  await page.fill("#c-until", local(1));
  await page.locator("#create button").click();
});
await page.evaluate(() => (location.hash = "#/mandates"));
await page.waitForSelector('#view a[href^="#/mandates/"]:not([href$="new"])');
const id = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#view a[href^="#/mandates/"]')].map((a) => Number(a.hash.split("/")[2]) || 0)));
check(id > 1 && before >= 0, `mandate #${id} is listed`);
await act(`mandates/${id}`, `revoke mandate #${id}`, () => page.locator("#m-revoke").click());
await shows(`mandates/${id}`, "Revoked", "the dashboard shows it as revoked");
await act("security", "withdraw 1 to the owner", async () => {
  await page.fill("#withdraw-amount", "1");
  await page.locator("#withdraw button").click();
});
check(errors.length === 0, `no page errors ${errors.slice(0, 2).join("; ")}`);
await browser.close();
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
