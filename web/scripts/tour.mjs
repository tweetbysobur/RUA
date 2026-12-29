// Walks the guided tour on the public demo wallet, on a desktop and a phone, and reads the guide. Reads testnet, sends nothing.
//   node scripts/tour.mjs http://localhost:4777/ [folder for screenshots]
// Needs: npm install --no-save playwright@1.66.1 axe-core@4.14.1
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const [base = "http://localhost:4173/", shots] = process.argv.slice(2);
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const STOPS = ["#/", "#/mandates/1", "#/shop", "#/mandates", "#/activity", "#/alerts", "#/security", "#/guide"];
let failed = 0;
const check = (ok, name, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? `  (${detail})` : ""}`);
};
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const walk = async (size, width, height) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const accessible = async (name) => {
    await page.evaluate(axe);
    const found = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes[0].target.join(" ")}`));
    check(!found.length, `${size}: axe ${name}`, found.join("; "));
  };
  await page.goto(base);
  await page.goto(`${base}#/`);
  await page.getByRole("link", { name: "Take the tour" }).click();
  for (const [i, hash] of STOPS.entries()) {
    await page.waitForFunction(([h, n]) => location.hash === h && document.querySelector(".tour-text")?.textContent.startsWith(`${n} of`) && !document.querySelector(".tour-light")?.hidden, [hash, i + 1]);
    await page.waitForTimeout(250);
    const at = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const [c, l] = [box(".tour-card"), box(".tour-light")];
      return {
        whole: c.top >= 0 && c.left >= 0 && c.right <= innerWidth + 1 && c.bottom <= innerHeight + 1,
        // How much of the lit part the card leaves free.
        free: 1 - (Math.max(0, Math.min(c.right, l.right) - Math.max(c.left, l.left)) * Math.max(0, Math.min(c.bottom, l.bottom) - Math.max(c.top, l.top))) / (l.width * l.height),
        focus: document.activeElement?.id,
        lit: l.height,
      };
    });
    check(at.whole && at.free > 0.4 && at.lit > 60 && at.focus === "tour-next", `${size}: stop ${i + 1}, ${hash}`, JSON.stringify(at));
    if (shots) await page.screenshot({ path: `${shots}/${size}-${i + 1}.png` });
    if (i === 2) {
      await page.locator("#tour-back").click();
      await page.waitForFunction((h) => location.hash === h, STOPS[1]);
      await page.locator("#tour-next").click();
      await page.waitForFunction((h) => location.hash === h, hash);
      await accessible("the tour");
    }
    if (i < STOPS.length - 1) await page.keyboard.press("Enter");
  }
  await page.locator("#tour-next").click();
  check((await page.locator("dialog.tour").count()) === 0, `${size}: the tour ends on the guide`);
  if (shots) await page.screenshot({ path: `${shots}/${size}-guide.png`, fullPage: true });
  await accessible("the guide");
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${size}: nothing is wider than the screen`);
  await page.locator("#tour").click();
  await page.locator("dialog.tour").waitFor();
  await page.keyboard.press("Escape");
  check((await page.locator("dialog.tour").count()) === 0, `${size}: Escape leaves the tour`);
  await page.locator("#tour").click();
  await page.locator("#tour-next").click();
  await page.waitForFunction(() => location.hash === "#/mandates/1");
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector("dialog.tour"));
  check(true, `${size}: the back button leaves the tour`);
  check(!errors.length, `${size}: no page errors`, errors.join("; "));
  await page.close();
};
await Promise.all([walk("desktop", 1280, 900), walk("phone", 390, 844)].map((p) => p.catch((e) => check(false, e.message.split("\n")[0]))));
await browser.close();
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
