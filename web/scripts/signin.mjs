// Signing in as a new person, with real testnet transactions: connect, create
// a wallet, add money, come back, withdraw, sign out, and return on another
// device. A stand-in replaces the wallet extension. It signs with an account
// this script makes and forgets. The key never enters the page.
// Needs: npm install --no-save playwright@1.66.1
// Usage: node scripts/signin.mjs <preview-url> [screenshot-folder]
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium } from "playwright";

const [url, shots] = process.argv.slice(2);
const person = Keypair.random();
const browser = await chromium.launch();
const errors = [];
let decline = false;
let failed = 0;
const check = (ok, name, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

/** A browser with the stand-in wallet installed and nothing saved. */
async function device(width = 1280, height = 900, passphrase = Networks.TESTNET) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.exposeFunction("__sign", (xdr) => {
    if (decline) return null;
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
  }, [person.publicKey(), passphrase]);
  return page;
}
const text = (page, sel = "#main") => page.locator(sel).innerText();
const has = (page, words, ms = 60_000) => page.waitForFunction((w) => document.querySelector("#main")?.innerText.includes(w), words, { timeout: ms }).then(() => true, () => false);
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : null);
const walletIn = (page) => new URL(page.url()).searchParams.get("wallet");

/** The wallet in the kit's list, not the link to it on the sign in card. */
const listed = (page) => page.getByText("Varial", { exact: true }).and(page.locator(":not(a)")).last();
async function connect(page, button = "#sign-in") {
  await page.locator(button).click();
  // The kit lists Freighter under its current name, Varial.
  await listed(page).click();
}
async function confirm(page, name) {
  await page.waitForSelector("#review-go:not([disabled])", { timeout: 60_000 });
  await shot(page, `review-${name}`);
  await page.locator("#review-go").click();
}

const page = await device();

// ----- Signed out -----
await page.goto(url);
await page.locator(".nav .btn").click();
await page.waitForSelector("#sign-in");
check((await text(page)).includes("Sign in to RUA") && !(await page.locator("#sidebar").isVisible()), "the dashboard asks for a sign in, and shows nothing else");
await shot(page, "1-sign-in");
await page.goto(`${url}#/security`);
await page.waitForSelector("#sign-in");
check(!(await page.locator("#sidebar").isVisible()), "every dashboard address asks for a sign in");
await page.locator("#sign-in").click();
await listed(page).waitFor();
await page.waitForTimeout(400);
await shot(page, "2-choose-wallet");
await page.reload();
await page.waitForSelector("#sign-in");

// ----- A new person creates a wallet -----
await connect(page);
check((await has(page, "Create your RUA wallet")) && !(await text(page)).includes("not on Testnet"), "a new account is offered a wallet, with no warning");
await shot(page, "3-create");
decline = true;
await page.locator("#create-wallet").click();
await confirm(page, "create");
check(await has(page, "You cancelled in your wallet. Nothing was sent."), "a declined signature sends nothing and says so");
await page.locator("#review-cancel").click();
decline = false;
await page.locator("#create-wallet").click();
await confirm(page, "create");
check(await has(page, "Three steps before your agent can pay", 120_000), "the wallet is created and opens");
const wallet = walletIn(page);
console.log(`      account ${person.publicKey()}\n      wallet  ${wallet}`);
await shot(page, "4-new-wallet");
check(await page.locator("#toggle-pause").isVisible(), "the person is the owner");

await page.locator("#add-money button").click();
await confirm(page, "add-money");
check(await has(page, "Done, confirmed by the ledger", 90_000), "test money is added");
await page.waitForFunction(() => document.querySelector(".balance .amount")?.textContent === "10 XLM", null, { timeout: 60_000 }).catch(() => {});
check((await text(page, ".balance .amount")) === "10 XLM", "the balance shows it");
await shot(page, "5-funded");

// ----- Coming back -----
await page.reload();
await page.waitForSelector("#toggle-pause", { timeout: 60_000 });
check(true, "a reload keeps the person signed in");
await page.goto(url);
await page.locator(".nav .btn").click();
await page.waitForSelector("#toggle-pause", { timeout: 60_000 });
check(walletIn(page) === wallet, "Sign in on the landing page opens their own wallet at once");
await page.goto(`${url}#/security`);
await page.waitForSelector("#withdraw", { timeout: 60_000 });
await page.fill("#withdraw-amount", "4");
await page.locator("#withdraw button").click();
await confirm(page, "withdraw");
check(await has(page, "Done, confirmed by the ledger", 90_000), "the owner withdraws");

// ----- The public demo, then back home -----
await page.goto(`${url}?wallet=${process.env.DEMO ?? "CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS"}#/`);
await page.waitForSelector("#wallet-line:not([hidden])", { timeout: 60_000 });
check((await page.locator("#toggle-pause").count()) === 0, "in someone else's wallet there are no owner buttons");
await page.locator("#my-wallet").click();
await page.waitForSelector("#toggle-pause", { timeout: 60_000 });
check(walletIn(page) === wallet, "My wallet leads back");

// ----- Sign out -----
await page.locator("#leave").click();
await page.waitForSelector("#sign-in");
check(walletIn(page) === null && !(await text(page)).includes(wallet), "signing out closes the wallet");
await page.reload();
await page.waitForSelector("#sign-in");
check(true, "a reload stays signed out");
await page.goBack();
await page.waitForTimeout(1500);
check((await page.locator("#toggle-pause").count()) === 0, "going back after signing out shows no owner buttons");

// ----- Another device, a phone, with nothing saved -----
const phone = await device(390, 844);
await phone.goto(`${url}#/`);
await phone.waitForSelector("#sign-in");
await shot(phone, "phone-1-sign-in");
await connect(phone);
await phone.waitForSelector("#toggle-pause", { timeout: 60_000 });
check(walletIn(phone) === wallet && (await has(phone, "6 XLM")), "another device finds the same wallet from the account alone");
await shot(phone, "phone-2-wallet");
check(!(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "nothing is wider than the phone");

// ----- Signing in from the public demo opens the person's own wallet -----
const visitor = await device();
await visitor.goto(`${url}?wallet=${process.env.DEMO ?? "CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS"}#/`);
await visitor.waitForSelector("#wallet-line:not([hidden])", { timeout: 60_000 });
check(!(await visitor.locator("#change").isVisible()), "a visitor reads the public demo without a sign in, and cannot open others");
await shot(visitor, "6-public-demo");
await connect(visitor, "#connect");
await visitor.waitForSelector("#toggle-pause", { timeout: 60_000 });
check(walletIn(visitor) === wallet, "signing in there opens their own wallet");

// ----- A wallet set to the main network -----
const elsewhere = await device(1280, 900, Networks.PUBLIC);
await elsewhere.goto(`${url}#/`);
await elsewhere.waitForSelector("#sign-in");
await connect(elsewhere);
await elsewhere.waitForSelector("#toggle-pause", { timeout: 60_000 });
check((await has(elsewhere, "Switch its network to Testnet", 5000)) && (await elsewhere.locator("#message.error").count()) === 1, "a wallet on another network gets a clear warning");

// ----- Testnet out of reach -----
const offline = await device();
await offline.context().route("**/soroban-testnet.stellar.org/**", (r) => r.abort());
await offline.goto(`${url}#/`);
await offline.waitForSelector("#sign-in");
await connect(offline);
await offline.waitForSelector("#find-again", { timeout: 60_000 });
check((await offline.locator("#create-wallet").count()) === 0, "when testnet does not answer, it never offers a second wallet");
await offline.context().unroute("**/soroban-testnet.stellar.org/**");
await offline.locator("#find-again").click();
await offline.waitForSelector("#toggle-pause", { timeout: 60_000 });
check(true, "Try again finds the wallet");

check(errors.length === 0, `no page errors ${errors.slice(0, 3).join("; ")}`);
await browser.close();
console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
