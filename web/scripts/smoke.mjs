// Opens the built dashboard against a live testnet wallet in headless
// Chromium, waits for the wallet data, and saves screenshots of each view.
// Usage: node scripts/smoke.mjs <preview-url> <wallet-id> <out-prefix>
import { chromium } from "playwright";

const [url, wallet, out = "dashboard"] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];
for (const [label, width] of [["wide", 1200], ["phone", 375]]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${url}?wallet=${wallet}#/`);
  await page.waitForFunction(() => document.querySelector("#view .amount")?.textContent?.match(/XLM|USDC/), null, { timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector("#message")?.textContent !== "Reading wallet...", null, { timeout: 60_000 });
  for (const view of ["", "mandates", "mandates/1", "activity", "alerts"]) {
    await page.goto(`${url}?wallet=${wallet}#/${view}`);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}-${label}-${(view || "overview").replace("/", "-")}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (overflow) errors.push(`${label} ${view || "overview"}: page is wider than the screen`);
  }
  if (label === "wide") {
    await page.goto(`${url}?wallet=${wallet}#/activity`);
    await page.waitForTimeout(500);
    console.log(`payment rows: ${await page.locator("table.payments tbody tr").count()}`);
    console.log(`message: ${(await page.textContent("#message")) || "-"}`);
    const first = page.locator('a[href^="#/receipt/"]').first();
    if (await first.count()) {
      await first.click();
      await page.waitForFunction(() => location.hash.startsWith("#/receipt/") && document.querySelector("#view ul.checks"), null, { timeout: 90_000 });
      console.log(`receipt: ${await page.textContent("#view p")}`);
      for (const li of await page.locator("#view ul.checks li").allTextContents()) console.log(`  check ${li}`);
      await page.screenshot({ path: `${out}-receipt.png`, fullPage: true });
    }
  }
  await page.close();
}
await browser.close();
if (errors.length) {
  console.error(`problems:\n${errors.join("\n")}`);
  process.exit(1);
}
