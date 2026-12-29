// Screenshots of the built site against a live testnet wallet, read only.
// Writes the landing page previews and the images in docs/brand/screenshots.
// Usage: node scripts/shots.mjs <preview-url> <wallet-id> [previews|docs]
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const [url, wallet, what = "docs"] = process.argv.slice(2);
const dir = (p) => fileURLToPath(new URL(p, import.meta.url));
const browser = await chromium.launch();

async function open(width, height, hash, scale = 1) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: "reduce", timezoneId: "UTC", locale: "en-GB" });
  if (hash === null) {
    await page.goto(url);
    await page.waitForSelector("#landing h1");
    await page.evaluate(async () => {
      for (const img of document.querySelectorAll("#landing img")) img.loading = "eager";
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    });
  } else {
    await page.goto(`${url}?wallet=${wallet}#/${hash}`);
    await page.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
    if (hash.startsWith("receipt/")) await page.waitForSelector("#view ul.checks", { timeout: 90_000 });
  }
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/** The newest payment, so the receipt shot shows a real one. */
async function latestReceipt() {
  const page = await open(1200, 800, "activity");
  const href = await page.locator('a[href^="#/receipt/"]').first().getAttribute("href");
  await page.close();
  return href.slice(2);
}

const receipt = await latestReceipt();
const shots =
  what === "previews"
    ? [
        // Real crops of the content column, without the app chrome.
        ["../src/landing/img/mandate.jpg", 620, 900, "mandates/1", 2, "#view .card"],
        ["../src/landing/img/receipt.jpg", 620, 900, receipt, 2, "#receipt-body .panel:nth-child(2)"],
      ]
    : [
        ["../../docs/brand/screenshots/hero-1440.jpg", 1440, 900, null, 1],
        ["../../docs/brand/screenshots/hero-375.jpg", 375, 812, null, 1],
        ...[
        ["landing", null],
        ["overview", ""],
        ["shopper", "shop"],
        ["guide", "guide"],
        ["agents", "agents"],
        ["mandates", "mandates"],
        ["mandate-1", "mandates/1"],
        ["payments", "activity"],
        ["receipt", receipt],
        ["spending", "analytics"],
        ["alerts", "alerts"],
        ["security", "security"],
      ].flatMap(([name, hash]) =>
        [
          ["desktop", 1280, 800],
          ["tablet", 820, 1180],
          ["phone", 375, 812],
        ]
          .filter(([size]) => size !== "tablet" || ["landing", "overview", "mandate-1"].includes(name))
          .map(([size, w, h]) => [`../../docs/brand/screenshots/${name}-${size}.jpg`, w, h, hash, 1]),
      ),
      ];

for (const [file, width, height, hash, scale, from] of shots) {
  const page = await open(width, height, hash, scale);
  let clip;
  if (from) {
    const box = await page.locator(from).first().boundingBox();
    clip = { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: ((box.width + 16) * 3) / 4 };
  }
  await page.screenshot({ path: dir(file), type: "jpeg", quality: what === "previews" ? 82 : 70, fullPage: (what !== "previews" && !file.includes("/hero-")) || Boolean(from), clip });
  console.log(file);
  await page.close();
}
await browser.close();
