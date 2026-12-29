import assert from "node:assert/strict";
import { test } from "node:test";
import { WalletWindowError, stopWaiting, throughWindow } from "../src/wallet-window.ts";

/** A wallet that opens a window and never answers by itself. */
function browser(win: unknown) {
  const open = () => win;
  (globalThis as { window?: unknown }).window = { open };
  return { restored: () => (globalThis as unknown as { window: { open: unknown } }).window.open === open };
}
const fake = () => ({ closed: false, focused: 0, focus() { this.focused++; }, close() { this.closed = true; } });
const silent = () => throughWindow(() => (window.open("https://wallet.example"), new Promise<string>(() => {})));

test("a blocked window is reported at once", async () => {
  const page = browser(null);
  await assert.rejects(silent(), (e: Error) => e instanceof WalletWindowError && /Allow pop-ups/.test(e.message));
  assert.ok(page.restored());
});

test("a closed window ends the wait", async () => {
  const win = fake();
  browser(win);
  const asked = silent();
  assert.equal(win.focused, 1);
  win.close();
  await assert.rejects(asked, /closed before you confirmed/);
  assert.equal(stopWaiting(), false);
});

test("cancel closes the window and stops the wait", async () => {
  const win = fake();
  browser(win);
  const asked = silent();
  assert.equal(stopWaiting(), true);
  assert.ok(win.closed);
  await assert.rejects(asked, /You cancelled/);
});

test("an answer wins, also when the wallet closes its window right after", async () => {
  const win = fake();
  browser(win);
  const asked = throughWindow(async () => {
    window.open("https://wallet.example");
    await new Promise((r) => setTimeout(r, 20));
    win.close();
    await new Promise((r) => setTimeout(r, 600));
    return "signed";
  });
  assert.equal(await asked, "signed");
});

test("a wallet without a window works as before", async () => {
  browser(null);
  assert.equal(await throughWindow(async () => "signed"), "signed");
  await assert.rejects(throughWindow(async () => Promise.reject(new Error("rejected"))), /rejected/);
});
