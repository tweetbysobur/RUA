import assert from "node:assert/strict";
import { test } from "node:test";
import { settlePending } from "../src/agent.js";
import { buildReceipt, verified, verifyReceipt } from "../src/receipt.js";
import { PaymentPending } from "../src/wallet.js";
import { ASSET, FAKE_WALLET, FakeLedger, MERCHANT, hex32, newStore, payChallenge, trust } from "./fixtures.js";

const NOW = 1_800_000_000;

async function receiptFor(ledger: FakeLedger) {
  const { store } = newStore();
  const p = payChallenge(store, ledger, NOW);
  return buildReceipt(ledger, { tx: p.tx, merchant: MERCHANT, asset: ASSET, reference: p.reference.toString("hex") });
}

test("a genuine receipt passes every check", async () => {
  const ledger = new FakeLedger();
  const receipt = await receiptFor(ledger);
  const checks = await verifyReceipt(receipt, ledger, trust);
  assert.equal(verified(checks), true, JSON.stringify(checks));
});

test("tampering with any field fails verification", async () => {
  const ledger = new FakeLedger();
  const receipt = await receiptFor(ledger);
  for (const changed of [
    { ...receipt, amount: "5000000" },
    { ...receipt, reference: hex32() },
    { ...receipt, nonce: "7" },
    { ...receipt, mandateId: 2 },
    { ...receipt, spentAfter: "1" },
    { ...receipt, commitment: hex32() },
    { ...receipt, tx: hex32() },
    { ...receipt, wallet: FAKE_WALLET },
  ]) {
    assert.equal(verified(await verifyReceipt(changed, ledger, trust)), false);
  }
});

test("a receipt from another network fails", async () => {
  const ledger = new FakeLedger();
  const receipt = await receiptFor(ledger);
  const checks = await verifyReceipt(receipt, ledger, { ...trust, passphrase: "Public Global Stellar Network ; September 2015" });
  assert.equal(checks.find((c) => c.name === "network")?.ok, false);
});

test("a receipt from an untrusted wallet code fails", async () => {
  const ledger = new FakeLedger();
  const receipt = await receiptFor(ledger);
  const checks = await verifyReceipt(receipt, ledger, { ...trust, walletWasmHashes: [hex32()] });
  assert.equal(checks.find((c) => c.name === "wallet code is RUA")?.ok, false);
});

test("an unconfirmed payment is never paid twice", async () => {
  const pending = { confirm: async () => Promise.reject(new PaymentPending("aa")) };
  // The reference shows up as used: the payment landed.
  assert.equal(await settlePending("aa", Buffer.alloc(32), { ...pending, referenceUsed: async () => true }), "aa");
  // Still unknown: stop and report instead of paying again.
  await assert.rejects(settlePending("aa", Buffer.alloc(32), { ...pending, referenceUsed: async () => false }), /Not paying again/);
});
