// Quality checks on the built site against a live testnet wallet. Nothing is
// signed or sent: the owner flows use a stand-in wallet extension that only
// reports the owner's public address and declines every signature, and any
// sendTransaction call is blocked and counted.
// Needs: npm install --no-save playwright@1.66.1 axe-core@4.14.1
// Usage: node scripts/qa.mjs <preview-url> <wallet-id> [pages|use|motion|owner|failures]
// Name a part to run it alone, so the parts can run side by side.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { chromium } from "playwright";

const [url, wallet, only] = process.argv.slice(2);
const PARTS = ["pages", "use", "motion", "owner", "failures"];
if (only && !PARTS.includes(only)) throw new Error(`Unknown part ${only}. Use one of: ${PARTS.join(", ")}`);
const runs = (part) => !only || only === part;
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const browser = await chromium.launch();
let failed = 0;
const check = (ok, name, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

// ----- Colour contrast of the token pairs -----

const tokens = readFileSync(fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url)), "utf8");
const hex = Object.fromEntries([...tokens.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const pairs = [
  // [foreground, background, minimum, use]
  ["ink", "white", 4.5, "body text on cards"],
  ["ink", "canvas", 4.5, "body text on the app canvas"],
  ["white", "gold-deep", 4.5, "words on gold: buttons, current page, table heads, cards"],
  ["white", "gold-deep-hover", 4.5, "the same on hover, commands"],
  ["text-muted", "white", 4.5, "supporting text on cards"],
  ["text-muted", "canvas", 4.5, "supporting text on canvas"],
  ["white", "gold-wall", 3, "large words on the lighter gold"],
  ["gold-text", "white", 4.5, "amounts"],
  ["gold-text", "canvas", 4.5, "amounts on canvas"],
  ["gold-wall", "white", 3, "status dots, icons and ghost button borders"],
  ["gold-wall", "canvas", 3, "the same on canvas"],
  ["gold-dark", "white", 4.5, "links"],
  ["gold-dark", "canvas", 4.5, "links on canvas"],
  ["gold-dark", "gold-pale", 4.5, "menu links, tabs and white buttons on hover"],
  ["red", "white", 4.5, "errors and refusals"],
  ["red", "canvas", 4.5, "errors on canvas"],
  ["red", "red-pale", 4.5, "danger button on hover"],
  ["white", "ink", 4.5, "toast, tooltip"],
  ["gold-dark", "white", 3, "focus ring"],
  ["gold-dark", "canvas", 3, "focus ring on canvas"],
  ["line-strong", "white", 3, "input and ghost button borders"],
  ["line-strong", "canvas", 3, "borders on canvas"],
];
if (runs("pages")) for (const [fg, bg, min, use] of pairs) {
  const r = ratio(luminance(rgb(hex[fg])), luminance(rgb(hex[bg])));
  check(r >= min, `contrast ${fg} on ${bg}: ${r.toFixed(2)} (needs ${min})`, use);
}

// ----- Pages -----

const errors = [];
let sends = 0;

async function newPage(width = 1280, height = 800, options = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  await context.route("**/*", (route) => {
    if (route.request().postData()?.includes('"sendTransaction"')) {
      sends++;
      return route.abort();
    }
    return route.continue();
  });
  // Count gates and match cuts, and remember which elements were named for a cut.
  await context.addInitScript(() => {
    window.__gates = 0;
    new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains("gateway") && window.__gates++))).observe(document, { childList: true, subtree: true });
    window.__cuts = [];
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    const named = () => [...document.querySelectorAll("[style*='view-transition-name']")].map((e) => e.closest("[data-entity]")?.dataset.entity);
    document.startViewTransition = (update) => {
      const cut = { from: named(), to: [], skipped: false };
      window.__cuts.push(cut);
      const t = start(async () => {
        await update();
        cut.to = named();
      });
      t.ready.catch(() => (cut.skipped = true));
      return t;
    };
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return page;
}

/** A wallet extension that shares this address and declines every signature. */
const standIn = (page, account) =>
  page.addInitScript((address) => {
    window.freighter = true;
    window.addEventListener("message", (e) => {
      if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      const networkDetails = { network: "TESTNET", networkPassphrase: "Test SDF Network ; September 2015" };
      const reply = { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: e.data.messageId, isConnected: true, isAllowed: true, publicKey: address, networkDetails };
      if (e.data.type === "SUBMIT_TRANSACTION") reply.apiError = { code: -4, message: "User declined access" };
      window.postMessage(reply, window.location.origin);
    });
  }, account);

/** The kit lists Freighter under its current name, Varial. The sign in card also links to it. */
async function connect(page, button) {
  await page.locator(button).click();
  await page.getByText("Varial", { exact: true }).and(page.locator(":not(a)")).last().click();
}

const go = async (page, hash) => {
  const to = `${url}?wallet=${wallet}#/${hash}`;
  // Going to the address that is already open changes nothing, so load it again.
  await (page.url() === new URL(to).href ? page.reload() : page.goto(to));
  await page.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
  if (hash.startsWith("receipt/")) await page.waitForSelector("#view ul.checks", { timeout: 90_000 });
};

/** Words on gold are white. On the lighter gold they are also large, nothing is written on the brightest one, and words on the pale tint are gold. */
const wordsOnGold = (page) =>
  page.evaluate((tokens) => {
    const [white, dark, pale, bright, wall, ...deep] = tokens;
    const wrong = [];
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode.data.trim();
      const el = words.currentNode.parentElement;
      if (!text || !el.checkVisibility()) continue;
      let under = el;
      while (under && getComputedStyle(under).backgroundColor === "rgba(0, 0, 0, 0)") under = under.parentElement;
      const fill = under && getComputedStyle(under).backgroundColor;
      if (![pale, bright, wall, ...deep].includes(fill)) continue;
      const style = getComputedStyle(el);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && style.fontWeight >= 700);
      const colour = el instanceof SVGElement ? style.fill : style.color;
      const ok = fill === pale ? colour === dark : colour === white && fill !== bright && (fill !== wall || large);
      if (!ok) wrong.push(`"${text.slice(0, 24)}" ${colour} ${size}px`);
    }
    return wrong;
  }, ["white", "gold-dark", "gold-pale", "gold", "gold-wall", "gold-deep", "gold-deep-hover"].map((name) => `rgb(${rgb(hex[name]).join(", ")})`));

async function scan(page, name) {
  const wrong = await wordsOnGold(page);
  check(wrong.length === 0, `words on gold are white ${name}`, wrong.slice(0, 4).join(", "));
  await page.addScriptTag({ content: axe });
  const found = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((v) => `${v.id} x${v.nodes.length}: ${v.nodes[0].target.join(" ")}`));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(found.length === 0, `axe ${name}`, found.join("; "));
  check(!overflow, `no sideways scroll ${name}`);
}

const probe = await newPage();
await go(probe, "activity");
const receipt = (await probe.locator('a[href^="#/receipt/"]').first().getAttribute("href")).slice(2);
const agent = await (async () => {
  await go(probe, "agents");
  return (await probe.locator('a[href^="#/agents/"]').first().getAttribute("href")).slice(2);
})();
await probe.context().close();

const routes = ["", "shop", "guide", "agents", agent, "mandates", "mandates/1", "mandates/new", "activity", receipt, "analytics", "alerts", "security"];
if (runs("pages")) for (const [width, height] of [[1280, 800], [820, 1180], [375, 812]]) {
  const page = await newPage(width, height, { reducedMotion: "reduce" });
  await page.goto(url);
  await page.waitForSelector("#landing h1");
  await scan(page, `landing at ${width}`);
  for (const route of routes) {
    await go(page, route);
    await scan(page, `#/${route.replace(/[A-Z0-9]{56}|[0-9a-f]{64}/, ":id")} at ${width}`);
  }
  await page.context().close();
}
if (runs("pages")) {
  // Turning a phone upright: no screen is wider than the window, not even for one frame.
  const page = await newPage(740, 360, { reducedMotion: "reduce" });
  const wide = [];
  const turn = async (name) => {
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 740 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) wide.push(`${name} at ${width}: ${over}px`);
    }
    await page.setViewportSize({ width: 740, height: 360 });
  };
  await page.goto(url);
  await page.waitForSelector("#landing h1");
  await turn("landing");
  for (const route of routes) {
    await go(page, route);
    await turn(route.slice(0, 20));
  }
  check(wide.length === 0, "no sideways scroll after turning a small phone upright", wide.join(", "));
  await page.context().close();
}
if (runs("pages")) {
  const page = await newPage(1280, 800, { reducedMotion: "reduce" });
  await go(page, "activity");
  const wrong = [];
  for (const target of ['.sidebar nav a[href="#/agents"]', ".sidebar nav a.here", '[role="tab"][aria-selected="false"]', ".sidebar button:not(.icon-btn)"]) {
    await page.locator(`${target}:visible`).first().hover();
    await page.waitForTimeout(50);
    wrong.push(...(await wordsOnGold(page)));
  }
  await go(page, "alerts");
  await page.locator("button.ghost:visible").first().hover();
  await page.waitForTimeout(50);
  wrong.push(...(await wordsOnGold(page)));
  await go(page, "activity");
  check(wrong.length === 0, "no black words on gold under the pointer", wrong.slice(0, 4).join(", "));
  await page.addStyleTag({ content: "th { color: #16140f !important }" });
  await page.waitForTimeout(50);
  check((await wordsOnGold(page)).length === 5, "the gold check itself catches black words");
  await page.context().close();
}

// ----- Landing page tabs: mouse, keyboard, and a clean scan of every panel -----

if (runs("use")) for (const width of [1280, 375]) {
  const page = await newPage(width, 800, { reducedMotion: "reduce" });
  await page.goto(url);
  await page.waitForSelector("#landing h1");
  const hero = await page.evaluate(() => document.querySelector(".hero").getBoundingClientRect().width);
  check(hero === width, `hero artwork spans the screen at ${width}`, `${hero}`);
  await page.locator("[data-tab]").click();
  check((await page.locator("#pay [role=tabpanel]:visible").textContent()).includes("Nothing was sent"), `the refusal link opens its slip at ${width}`);
  await page.locator("#flow-tab-0").focus();
  await page.keyboard.press("ArrowRight");
  const at = await page.evaluate(() => [document.activeElement.id, document.querySelectorAll("#flow [role=tabpanel]:not([hidden])").length, document.querySelector("#flow-panel-1").hidden]);
  check(at[0] === "flow-tab-1" && at[1] === 1 && !at[2], `arrow keys move the how it works tabs at ${width}`);
  await scan(page, `landing, second tabs at ${width}`);
  await page.locator("#pay-tab-2").click();
  await page.keyboard.press("Tab");
  await page.locator("#flow-tab-2").click();
  await scan(page, `landing, third tabs at ${width}`);
  await page.context().close();
}

// ----- Landing page motion, and the way through the gate -----

const place = (page) =>
  page.evaluate(() => ({
    screen: ["landing", "app", "boot"].filter((id) => !document.getElementById(id).hidden).join(),
    y: Math.round(window.scrollY),
    focus: document.activeElement.id,
    gates: window.__gates,
    shut: Boolean(document.querySelector(".gateway") || document.querySelector(".crossing")),
  }));

if (runs("motion")) for (const [width, height] of [[1280, 800], [375, 812], [740, 360]]) {
  const page = await newPage(width, height);
  await page.goto(url);
  await page.waitForSelector("#landing h1");
  if (width === 375) {
    // The second card peeks in by a quarter, then comes up whole.
    const card = (share) =>
      page.evaluate(async (part) => {
        const el = document.querySelectorAll(".trio > li")[1];
        window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - window.innerHeight * 0.85 + el.offsetHeight * part);
        await new Promise((r) => setTimeout(r, 200));
        return el.classList.contains("seen");
      }, share);
    check(!(await card(0.25)) && (await card(1)), "a drawing waits until most of it is on screen");
  }
  // Down the page the way a person goes, half a screen at a time.
  const length = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < length; y += height / 2) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(80);
  }
  await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 10_000 }).catch(() => {});
  const rest = await page.evaluate(() => ({ waiting: document.querySelectorAll("#landing :is(h2, [data-act], .rise):not(.seen)").length, moving: document.getAnimations().length }));
  check(rest.waiting === 0 && rest.moving === 0, `everything on the landing page arrives, then rests at ${width}`, JSON.stringify(rest));
  await page.locator("#flow-tab-0").focus();
  await page.keyboard.press("ArrowRight");
  check((await page.evaluate(() => document.getAnimations().length)) === 0, `arrow keys change tabs at once at ${width}`);

  await page.locator(".last .btn").scrollIntoViewIfNeeded();
  const before = await place(page);
  await page.locator(".last .btn").click();
  await page.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
  await page.waitForSelector(".gateway", { state: "detached" });
  const inside = await place(page);
  check(inside.gates === 1 && inside.screen === "app" && !inside.shut && inside.y === 0 && inside.focus === "main", `the gate shuts, then opens on the wallet at ${width}`, JSON.stringify(inside));
  await page.goBack();
  await page.waitForSelector("#landing h1", { state: "visible" });
  const back = await place(page);
  check(back.y === before.y && back.gates === 1, `Back returns to the same place at ${width}`, `${before.y} and ${back.y}`);
  await page.goForward();
  await page.waitForSelector("#wallet-line", { state: "visible" });
  check((await place(page)).screen === "app", `Forward opens the wallet again at ${width}`);

  await page.goBack();
  await page.waitForSelector("#landing h1", { state: "visible" });
  await page.locator(".last .btn").click();
  await page.goBack();
  await page.waitForSelector(".gateway", { state: "detached" });
  const turned = await place(page);
  check(turned.screen === "landing" && !turned.shut && turned.y === before.y, `Back while the gate is shutting stays on the page at ${width}`, JSON.stringify(turned));
  await page.context().close();
}
if (runs("motion")) {
  const page = await newPage(1280, 800, { reducedMotion: "reduce" });
  await page.goto(url);
  await page.waitForSelector("#landing h1");
  // base.css cuts every transition to 0.01ms, so only longer ones are motion.
  const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.effect.getComputedTiming().duration > 1).map((a) => a.animationName ?? a.transitionProperty ?? "script"));
  check(moving.length === 0 && (await page.locator("#landing.moving").count()) === 0, "reduced motion: the landing page is complete at once", moving.join(", "));
  await page.locator("#proof").scrollIntoViewIfNeeded();
  const before = await place(page);
  await page.locator(".nav .btn").click();
  await page.waitForSelector("#app", { state: "visible" });
  const inside = await place(page);
  check(inside.gates === 0 && inside.y === 0, "reduced motion: the dashboard opens with no gate", JSON.stringify(inside));
  await page.goBack();
  await page.waitForSelector("#landing h1", { state: "visible" });
  check((await place(page)).y === before.y, "reduced motion: Back returns to the same place");
  await page.context().close();
}

// ----- Text over the hero artwork -----

if (runs("use")) for (const [width, height] of [[1440, 900], [1280, 720], [820, 1180], [375, 812]]) {
  const page = await newPage(width, height, { reducedMotion: "reduce" });
  await page.goto(url);
  await page.waitForSelector("#landing h1");
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.querySelector(".hero-art").decode();
  });
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll(".hero-text .word, .hero-text p")].flatMap((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
    }),
  );
  await page.addStyleTag({ content: ".hero-text h1, .hero-text p { color: transparent !important }" });
  // Wait for the repaint, or the first picture can still hold the letters.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  let darkest = 1;
  for (const clip of boxes) {
    const png = (await page.screenshot({ clip })).toString("base64");
    const pixels = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = new OffscreenCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, img.width, img.height).data;
      const out = [];
      for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]);
      return out;
    }, png);
    for (const p of pixels) darkest = Math.min(darkest, luminance(p));
  }
  const worst = ratio(darkest, luminance(rgb(hex.ink)));
  check(worst >= 4.5, `hero text contrast at ${width}x${height}: worst pixel ${worst.toFixed(2)}`);
  await page.context().close();
}

// ----- Keyboard, drawer and tabs -----

if (runs("use")) {
  const page = await newPage();
  await go(page, "");
  await page.keyboard.press("Tab");
  check(await page.evaluate(() => document.activeElement.classList.contains("skip")), "first Tab reaches the skip link");
  await page.keyboard.press("Enter");
  check(await page.evaluate(() => document.activeElement.id === "main"), "skip link moves focus to the content");
  await page.locator("#collapse").click();
  check(await page.locator("#app.collapsed").count() === 1, "sidebar collapses");
  await page.locator("#sidebar nav a").nth(2).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  const tip = await page.evaluate(() => getComputedStyle(document.activeElement, "::after").visibility);
  check(tip === "visible", "collapsed item shows its tooltip on keyboard focus");
  await page.reload();
  await page.waitForSelector("#app.collapsed");
  check(true, "collapsed state is kept after reload");
  await page.locator("#collapse").click();
  await go(page, "activity");
  await page.locator("#tab-payments").focus();
  await page.keyboard.press("ArrowRight");
  check((await page.locator("#tab-changes").getAttribute("aria-selected")) === "true" && (await page.locator("#panel-changes").isVisible()), "arrow keys move between tabs");
  await go(page, receipt);
  await page.locator("#show-json").click();
  check(await page.locator("#dialog[open]").count() === 1, "receipt data opens in a dialog");
  await page.keyboard.press("Escape");
  check(await page.evaluate(() => document.activeElement.id === "show-json"), "Escape closes the dialog and returns focus");
  await page.context().close();
}
if (runs("use")) {
  const page = await newPage(375, 812);
  await go(page, "");
  check(!(await page.locator("#sidebar").isVisible()), "phone: sidebar is closed at first");
  await page.locator("#menu").focus();
  await page.keyboard.press("Enter");
  check(await page.locator("#sidebar nav a").first().evaluate((a) => a === document.activeElement), "phone: opening the drawer moves focus into it");
  check(await page.evaluate(() => document.getElementById("main-col").inert), "phone: the page behind the drawer is inert");
  await page.keyboard.press("Escape");
  check(await page.evaluate(() => document.activeElement.id === "menu"), "phone: Escape closes the drawer and returns focus");
  await page.locator("#menu").click();
  await page.locator('#sidebar a[href="#/mandates"]').click();
  await page.waitForSelector("#view .panel");
  await page.waitForTimeout(400);
  check(!(await page.locator("#sidebar").isVisible()), "phone: choosing a page closes the drawer");
  await page.locator("#sidebar .brand").evaluate((a) => a.click());
  await page.waitForSelector("#landing h1", { state: "visible" });
  check(true, "logo returns to the landing page");
  await page.context().close();
}

// ----- Alerts: a warning can be set aside, and stays aside -----

if (runs("use")) {
  const page = await newPage(1280, 800, { reducedMotion: "reduce" });
  await go(page, "alerts");
  const words = () => page.locator("#view").innerText();
  check((await words()).includes("All clear") && !(await words()).includes("Needs a look"), "alerts: with nothing to look at, the page says so");
  await page.evaluate(() => localStorage.setItem("rua.thresholds", JSON.stringify({ burstCount: 2, burstMinutes: 5, largePayment: "0" })));
  await go(page, "alerts");
  const before = await page.locator("[data-settle]").count();
  check(before > 0 && (await words()).includes("If you asked for these, there is nothing to do"), "alerts: a warning says what to do", `${before} to look at`);
  for (let left = before; left; left--) await page.locator("[data-settle]").first().click();
  await go(page, "alerts");
  check((await page.locator("[data-settle]").count()) === 0 && (await words()).includes("All clear"), "alerts: checked warnings stay set aside after a reload");
}

// ----- Folding: panels, all panels at once, and the sidebar groups -----

if (runs("use")) {
  const page = await newPage(1280, 800, { reducedMotion: "reduce" });
  await go(page, "alerts");
  const panel = page.locator('[data-fold="action"]');
  const open = () => panel.evaluate((d) => d.open);
  const label = () => page.locator("#fold-all").textContent();
  check((await open()) && (await label()) === "Fold all", "fold: a panel starts open");
  await panel.locator("summary").focus();
  await page.keyboard.press("Enter");
  check(!(await open()) && !(await panel.locator(".panel-body").isVisible()), "fold: Enter folds a panel");
  await go(page, "alerts");
  check(!(await open()), "fold: it is still folded after a reload");
  await page.locator("#fold-all").click();
  check((await page.locator("#view details[data-fold][open]").count()) === 0 && (await label()) === "Unfold all", "fold: one button folds every panel");
  await page.locator("#fold-all").click();
  check((await page.locator("#view details[data-fold]:not([open])").count()) === 0 && (await label()) === "Fold all", "fold: the same button opens them again");
  const group = page.locator('[data-group="nav-safety"]');
  const link = (name) => page.locator(`#sidebar a[href="#/${name}"]`).isVisible();
  await group.click();
  check((await group.getAttribute("aria-expanded")) === "false" && !(await link("security")) && (await link("alerts")), "fold: a sidebar group folds and keeps the current page in view");
  await page.locator("#collapse").click();
  check(await link("security"), "fold: the narrow sidebar shows every page");
  await page.locator("#collapse").click();
  await go(page, "");
  check(!(await link("security")) && !(await link("alerts")), "fold: the sidebar group is still folded after a reload");
  await page.context().close();
}

// ----- Match cuts -----

async function cutTest(page, label) {
  await go(page, "mandates");
  check((await page.evaluate(() => window.__cuts.length)) === 0, `${label}: a direct load has no transition`);
  await page.locator('#view a[href="#/mandates/1"]').click();
  await page.waitForSelector("#view .card.head");
  await page.waitForTimeout(600);
  return page.evaluate(() => ({ cuts: window.__cuts, left: document.querySelectorAll("[style*='view-transition-name: entity']").length, focus: document.activeElement.tagName, y: window.scrollY }));
}
if (runs("use")) {
  const page = await newPage(1280, 800);
  const r = await cutTest(page, "motion");
  const same = (cut, key) => cut && !cut.skipped && cut.from.length && [...cut.from, ...cut.to].every((e) => e === key) && cut.to.length;
  check(same(r.cuts[0], "mandate:1"), "mandate card becomes the same mandate's header", JSON.stringify(r.cuts[0]));
  check(r.left === 0, "no transition names are left behind");
  check(r.focus === "H1" && r.y === 0, "going forward: top of page, focus on the heading");
  await page.goBack();
  await page.waitForTimeout(600);
  const back = await page.evaluate(() => ({ cut: window.__cuts[1], focus: document.activeElement.getAttribute("href") }));
  check(same(back.cut, "mandate:1"), "browser back matches the header to its card", JSON.stringify(back.cut));
  check(back.focus === "#/mandates/1", "going back: focus returns to the card that was opened", back.focus);
  await page.goForward();
  await page.waitForTimeout(600);
  check(same(await page.evaluate(() => window.__cuts[2]), "mandate:1"), "browser forward matches again");

  await go(page, "activity");
  await page.locator(`#view a[href="#/${receipt}"]`).click();
  await page.waitForSelector("#view ul.checks", { timeout: 90_000 });
  const pay = await page.evaluate(() => window.__cuts.at(-1));
  check(same(pay, `payment:${receipt.split("/")[1]}`), "payment row becomes the same payment's receipt", JSON.stringify(pay));

  await go(page, "agents");
  await page.locator(`#view a[href="#/${agent}"]`).click();
  await page.waitForTimeout(600);
  const a = await page.evaluate(() => window.__cuts.at(-1));
  check(same(a, `agent:${agent.split("/")[1]}`), "agent card becomes the same agent's header");
  await page.context().close();
}
if (runs("use")) {
  const page = await newPage(1280, 800, { reducedMotion: "reduce" });
  const r = await cutTest(page, "reduced motion");
  check(r.cuts.length === 0 && r.focus === "H1", "reduced motion: screens change at once, focus still moves");
  await page.context().close();
}

// ----- Owner actions, up to the signature -----

if (runs("owner")) {
  const page = await newPage(1280, 900, { reducedMotion: "reduce" });
  await go(page, "security");
  const owner = (await page.locator("#view dl.doc dd .mono").first().textContent()).trim();
  await standIn(page, owner);
  await go(page, "");
  await page.reload();
  await page.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
  await connect(page, "#connect");
  await page.waitForSelector("#toggle-pause", { timeout: 30_000 });
  check(true, "connecting the owner account shows the owner controls");

  const later = () => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 16);
  const commitment = "0".repeat(63) + "1";
  /** Open the review step, then decline in the stand-in wallet. */
  async function review(hash, name, act) {
    await page.evaluate((h) => (location.hash = `#/${h}`), hash);
    await page.waitForTimeout(300);
    await act();
    await page.waitForSelector("#review:not([hidden])");
    await page.waitForFunction(() => document.querySelector("#review-fee")?.textContent !== "Working it out...", null, { timeout: 60_000 });
    const fee = await page.locator("#review-fee").textContent();
    if (fee === "-") {
      const why = await page.locator("#review-state").textContent();
      check(why.startsWith("Failed:") && (await page.locator("#review-go").isDisabled()), `${name}: refused at review, before any signature`, why.slice(0, 90));
      return;
    }
    await page.locator("#review-go").click();
    await page.waitForFunction(() => /cancelled|Failed/.test(document.querySelector("#review-state")?.textContent ?? ""), null, { timeout: 30_000 });
    const text = await page.locator("#review-state").textContent();
    check(text.startsWith("You cancelled in your wallet"), `${name}: review shows the fee (${fee}), a declined signature sends nothing`, text.slice(0, 90));
    await page.locator("#review-cancel").click();
  }
  // Requests to testnet that get lost. The first few are asked again without a word.
  const RPC = "**/soroban-testnet.stellar.org/**";
  let lose = 2;
  await page.route(RPC, (r) => (lose-- > 0 ? r.abort() : r.fallback()));
  await review("security", "withdraw while requests get lost", async () => {
    await page.locator("#withdraw-amount").fill("1");
    await page.locator("#withdraw button").click();
  });
  lose = 1e9;
  await page.locator("#withdraw-amount").fill("1");
  await page.locator("#withdraw button").click();
  await page.waitForSelector("#review-go:not([disabled])", { timeout: 60_000 });
  check((await page.locator("#review-state").textContent()).includes("could not reach Stellar testnet") && (await page.locator("#review-go").textContent()) === "Try again", "testnet out of reach: the review says so and offers Try again");
  lose = 0;
  await page.locator("#review-go").click();
  await page.waitForFunction(() => /XLM/.test(document.querySelector("#review-fee")?.textContent ?? ""), null, { timeout: 60_000 });
  check((await page.locator("#review-go").textContent()) === "Confirm in wallet", "Try again builds it once testnet is back");
  await page.locator("#review-cancel").click();
  await page.unroute(RPC);
  await review("", "pause all", () => page.locator("#toggle-pause").click());
  await review("security", "withdraw", async () => {
    await page.fill("#withdraw-amount", "1");
    await page.locator("#withdraw button").click();
  });
  await review("security", "propose owner", async () => {
    await page.locator('[data-fold="ownership"] summary').click();
    await page.fill("#propose-owner", owner);
    await page.locator("#propose button").click();
  });
  await review("security", "set recovery", async () => {
    await page.fill("#recovery-address", owner);
    await page.fill("#recovery-minutes", "20");
    await page.locator("#recovery button").click();
  });
  await review("mandates/1", "pause mandate", () => page.locator("#m-pause").click());
  await review("mandates/1", "complete mandate", () => page.locator("#m-complete").click());
  await review("mandates/1", "revoke mandate", () => page.locator("#m-revoke").click());
  await review("mandates/1", "change end time", async () => {
    await page.fill("#m-until", later());
    await page.locator("#m-window button").click();
  });
  await review("mandates/1", "replace policy", async () => {
    await page.fill("#m-commitment", commitment);
    await page.locator("#m-policy button").click();
  });
  await review("mandates/new", "create mandate", async () => {
    await page.evaluate(() => (document.querySelector("#create").closest("details").open = true));
    await page.fill("#c-agent", agent.split("/")[1]);
    await page.fill("#c-commitment", commitment);
    await page.fill("#c-from", new Date().toISOString().slice(0, 16));
    await page.fill("#c-until", later());
    await page.locator("#create button").click();
  });

  // A policy file is read locally. This one is a test fixture, not the owner's.
  await page.evaluate(() => (location.hash = "#/mandates/1"));
  await page.waitForSelector("#policy-file");
  const [, amount, unit] = (await page.locator("#view").textContent()).match(/([\d.]+) (XLM|USDC)\s*spent in/) ?? [];
  const spent = Number(amount);
  const left = `${Number((12 - spent).toFixed(7))} ${unit} remaining`;
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.setInputFiles("#policy-file", { name: "fixture-policy.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ budget: "120000000", per_payment_limit: "50000000", merchants: ["FIXTURE-MERCHANT"], task: "QA fixture" })) });
  await page.waitForFunction(() => document.querySelector("#view")?.textContent.includes("QA fixture"));
  const shown = await page.locator("#view").textContent();
  check(shown.includes(`12 ${unit}`) && spent > 0 && shown.includes(left) && requests.length === 0, "policy file shows budget and remaining, with no request made");
  await page.context().close();
}

// ----- Error and empty states -----

if (runs("failures")) {
  {
    const page = await newPage(1280, 800);
    await page.goto(`${url}#/`);
    await page.waitForSelector("#sign-in");
    const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect.target.closest(".gate-art") && a instanceof CSSAnimation && a.playState === "running").length);
    const before = await moving();
    await page.locator("#still").click();
    const paused = await moving();
    await page.locator("#still").click();
    check(before > 0 && paused === 0 && (await moving()) > 0, "the sign in picture moves, and its button pauses and plays it", `${before}, ${paused}`);
    await page.context().close();
  }
  // An account nobody uses, so it has no wallet on testnet.
  const nobody = Keypair.random().publicKey();
  for (const width of [375, 800, 1280]) {
    const page = await newPage(width, 800, { reducedMotion: "reduce" });
    await standIn(page, nobody);
    await page.goto(`${url}#/`);
    await page.waitForSelector("#sign-in");
    check(!(await page.locator("#sidebar").isVisible()), `signed out: only the sign in card at ${width}`);
    await scan(page, `sign in at ${width}`);
    await connect(page, "#sign-in");
    await page.waitForSelector("#create-wallet", { timeout: 60_000 });
    await scan(page, `create a wallet at ${width}`);
    await page.context().close();
  }
  const page = await newPage();
  await standIn(page, nobody);
  await page.goto(`${url}#/`);
  await connect(page, "#sign-in");
  await page.locator("#view summary").click();
  await page.fill("#own-wallet-id", "abc");
  await page.locator("#open-wallet button").click();
  check((await page.locator("#message").textContent()).includes("starts with C"), "a malformed wallet ID is explained");
  await page.fill("#own-wallet-id", `C${"A".repeat(55)}`);
  await page.locator("#open-wallet button").click();
  await page.waitForSelector("#view .state.error", { timeout: 60_000 });
  check((await page.locator("#retry").count()) === 1, "an unreadable wallet shows an error with a retry");
  await go(page, "");
  await page.context().route("**/soroban-testnet.stellar.org/**", (r) => r.abort());
  await page.locator("#refresh").click();
  await page.waitForSelector("#stale .banner", { timeout: 60_000 });
  check((await page.locator("#stale").textContent()).includes("Could not refresh") && (await page.locator("#view .amount").count()) > 0, "a failed refresh keeps the old figures and says so");
  await page.context().close();
}

// ----- Slow and broken connections -----

if (runs("failures")) {
  // Vite names the dashboard file app-<hash>.js.
  const CHUNK = /\/assets\/app-[^/]+\.js/;
  const RPC = "**/soroban-testnet.stellar.org/**";

  const flaky = await newPage(375, 812);
  let tries = 0;
  await flaky.context().route(CHUNK, (r) => (++tries === 1 ? r.abort() : r.continue()));
  await go(flaky, "");
  check(tries === 2 && (await flaky.locator("#boot").isHidden()), "dashboard download fails once: it is retried and opens");
  await flaky.context().close();

  const down = await newPage(375, 812);
  await down.context().route(CHUNK, (r) => r.abort());
  await down.goto(`${url}?wallet=${wallet}#/`);
  await down.waitForSelector("#boot-reload:not([hidden])", { timeout: 30_000 });
  check((await down.locator("#boot-title").textContent()) === "The dashboard did not load", "dashboard download fails twice: the page says so");
  await scan(down, "failed dashboard download");
  await down.context().unroute(CHUNK);
  await down.locator("#boot-reload").click();
  await down.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
  check(true, "Reload opens the dashboard once the connection is back");
  await down.context().close();

  const outside = await newPage();
  await outside.goto(url);
  await outside.waitForSelector("#landing h1");
  await outside.context().route(CHUNK, (r) => r.abort());
  await outside.locator(".hero-text .btn.ghost").click();
  await outside.waitForSelector("#boot-reload", { state: "visible", timeout: 30_000 });
  await outside.waitForSelector(".gateway", { state: "detached" });
  check((await place(outside)).gates === 1 && (await outside.locator("#boot-title").textContent()) === "The dashboard did not load", "dashboard download fails behind the gate: it opens on the message");
  await outside.context().close();

  // The first files of the site, index-<hash>.js and index-<hash>.css, do not arrive. index.html has to cope alone.
  const SCRIPT = /\/assets\/index-[^/]+\.js/;
  const FIRST = /\/assets\/index-[^/]+\.(js|css)/;
  const said = (page) => page.locator("#boot-title").textContent();

  const fine = await newPage();
  await fine.addInitScript(() => new MutationObserver((list) => list.forEach((m) => m.target.id === "boot" && !m.target.hidden && (window.__said = true))).observe(document, { subtree: true, attributeFilter: ["hidden"] }));
  await fine.goto(url);
  await fine.waitForSelector("#landing h1");
  check(!(await fine.evaluate(() => window.__said)), "a normal visit never flashes the message");
  await fine.context().close();

  const blocked = await newPage(375, 812);
  await blocked.context().route(SCRIPT, (r) => r.abort());
  await blocked.goto(`${url}?wallet=${wallet}#/mandates/1`);
  await blocked.waitForSelector("#boot-reload", { state: "visible" });
  check((await said(blocked)) === "The page did not load", "main script blocked: the page says so");
  await blocked.context().unroute(SCRIPT);
  await blocked.locator("#boot-reload").click();
  await blocked.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
  check(blocked.url().endsWith("#/mandates/1") && (await blocked.locator("#boot").isHidden()), "Reload opens the same screen once the script arrives");
  await blocked.context().close();

  const missing = await newPage(375, 812);
  await missing.context().route(FIRST, (r) => r.fulfill({ status: 404 }));
  await missing.goto(url);
  await missing.waitForSelector("#boot-reload", { state: "visible" });
  const look = await missing.locator("#boot-reload").evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
  check(look.join() === ["white", "gold-deep"].map((name) => `rgb(${rgb(hex[name]).join(", ")})`).join(), "script and styles missing: the message keeps its look", look.join(" on "));
  await scan(missing, "message without script and styles");
  await missing.context().close();

  const late = await newPage(375, 812);
  await late.clock.install();
  let send;
  const held = new Promise((r) => (send = r));
  await late.context().route(SCRIPT, (r) => held.then(() => r.continue()));
  await late.goto(url, { waitUntil: "commit" });
  await late.waitForSelector("#boot-reload", { state: "attached" });
  await late.clock.runFor(12_500);
  check((await said(late)) === "Still loading the page" && (await late.locator("#boot-reload").isVisible()), "main script is slow: the page offers a reload");
  send();
  await late.waitForSelector("#landing h1");
  check(await late.locator("#boot").isHidden(), "the slow script arrives: the page opens by itself");
  await late.context().close();

  const off = await newPage(375, 812, { javaScriptEnabled: false });
  await off.goto(url);
  check((await said(off)) === "RUA needs JavaScript" && (await off.locator("#boot-title").isVisible()) && (await off.locator("#boot-reload").isHidden()), "JavaScript off: the page says what it needs");
  await off.context().close();

  // Testnet accepts the request and never answers. The clock is moved by hand.
  const hung = await newPage();
  await hung.clock.install();
  await hung.context().route(RPC, () => {});
  await hung.goto(`${url}?wallet=${wallet}#/`);
  await hung.waitForSelector("#view .skeleton");
  await hung.clock.runFor(20_500);
  await hung.waitForFunction(() => document.querySelector("#message").textContent.includes("Trying again"));
  await hung.clock.runFor(20_500);
  await hung.waitForSelector("#view .state.error");
  check((await hung.locator("#view").textContent()).includes("did not answer") && (await hung.locator("#retry").count()) === 1, "testnet never answers: the wait ends with a message and a retry");
  await hung.context().unroute(RPC);
  await hung.locator("#retry").click();
  await hung.waitForSelector("#wallet-line:not([hidden])", { timeout: 90_000 });
  check(true, "Try again reads the wallet once testnet is back");
  await hung.context().close();
}

await browser.close();
check(sends === 0, "no transaction was sent", `${sends} blocked`);
check(errors.length === 0, "no page errors", errors.slice(0, 3).join("; "));
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
