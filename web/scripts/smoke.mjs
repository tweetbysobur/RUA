// Opens the built dashboard against a live testnet wallet in headless
// Chromium, waits for the wallet data, and saves a screenshot.
// Usage: node scripts/smoke.mjs <preview-url> <wallet-id> <out.png>
import { chromium } from "playwright";

const [url, wallet, out = "dashboard.png"] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${url}?wallet=${wallet}`);
await page.waitForFunction(() => document.querySelector("#balance")?.textContent?.includes("XLM"), null, { timeout: 60_000 });
// load() clears the message once the payment history has loaded too.
await page.waitForFunction(() => document.querySelector("#message")?.textContent !== "Reading wallet...", null, { timeout: 60_000 });
const health = await fetch("https://soroban-testnet.stellar.org", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
}).then((r) => r.json());
console.log(`rpc keeps ledgers ${health.result?.oldestLedger} to ${health.result?.latestLedger}`);
await page.screenshot({ path: out, fullPage: true });
const rows = await page.locator("#payments tr").count();
console.log(`balance: ${await page.textContent("#balance")}`);
console.log(`spent today: ${await page.textContent("#spent")}`);
console.log(`payment rows: ${rows}`);
console.log(`message: ${(await page.textContent("#message")) || "-"}`);
await browser.close();
if (errors.length) {
  console.error(`page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
