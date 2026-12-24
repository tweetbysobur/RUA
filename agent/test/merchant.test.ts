import assert from "node:assert/strict";
import { test } from "node:test";
import { ChallengeStore } from "../src/challenge-store.js";
import { X402_VERSION, type PaymentPayload } from "../src/payment.js";
import { redeem } from "../src/redeem.js";
import { FAKE_WALLET, FakeLedger, OTHER_VERIFIER, WALLET, hex32, newStore, payChallenge, trust } from "./fixtures.js";

const NOW = 1_800_000_000;

function payload(accepted: PaymentPayload["accepted"], tx: string, challenge: string, secret: string): PaymentPayload {
  return { x402Version: X402_VERSION, accepted, payload: { transaction: tx, challenge, secret } };
}

test("the payer who knows the secret is served, with a receipt", async () => {
  const { store } = newStore();
  const ledger = new FakeLedger();
  const p = payChallenge(store, ledger, NOW);
  const r = await redeem({ store, view: ledger, trust, payment: payload(p.accepted, p.tx, p.record.challenge, p.secret), resource: "/network", now: NOW + 10 });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.again, false);
  assert.equal(r.receipt.wallet, WALLET);
  assert.equal(r.receipt.reference, p.reference.toString("hex"));
  assert.equal(store.get(p.record.challenge)?.status, "redeemed");
});

// H-1 regression. Before the fix the merchant served anyone who presented a
// paid transaction hash. Now the hash alone buys nothing.
test("a copied transaction hash cannot redeem someone else's payment", async () => {
  const { store } = newStore();
  const ledger = new FakeLedger();
  const p = payChallenge(store, ledger, NOW);

  // Observer gets its own challenge and presents the payer's hash with a guessed secret.
  const own = payChallenge(store, ledger, NOW);
  const stolen = await redeem({ store, view: ledger, trust, payment: payload(own.accepted, p.tx, own.record.challenge, hex32()), resource: "/network", now: NOW + 10 });
  assert.equal(stolen.ok, false);

  // Even knowing the payer's challenge does not help without the secret.
  const guessed = await redeem({ store, view: ledger, trust, payment: payload(p.accepted, p.tx, p.record.challenge, hex32()), resource: "/network", now: NOW + 10 });
  assert.deepEqual(guessed, { ok: false, reason: "no payment with this challenge and secret in the transaction" });

  // The real payer is still served.
  const payer = await redeem({ store, view: ledger, trust, payment: payload(p.accepted, p.tx, p.record.challenge, p.secret), resource: "/network", now: NOW + 20 });
  assert.equal(payer.ok, true);
});

test("expired challenges, changed terms and other resources are refused", async () => {
  const { store } = newStore();
  const ledger = new FakeLedger();
  const p = payChallenge(store, ledger, NOW);
  const ok = payload(p.accepted, p.tx, p.record.challenge, p.secret);

  const late = await redeem({ store, view: ledger, trust, payment: ok, resource: "/network", now: p.record.expiresAt + 120 });
  assert.deepEqual(late, { ok: false, reason: "challenge has expired" });

  const cheaper = payload({ ...p.accepted, amount: "1" }, p.tx, p.record.challenge, p.secret);
  assert.deepEqual(await redeem({ store, view: ledger, trust, payment: cheaper, resource: "/network", now: NOW }), { ok: false, reason: "payment does not match these terms" });

  const elsewhere = await redeem({ store, view: ledger, trust, payment: ok, resource: "/fees", now: NOW });
  assert.deepEqual(elsewhere, { ok: false, reason: "unknown challenge for this resource" });
});

test("a payment that landed after the challenge expired is refused", async () => {
  const { store } = newStore();
  const ledger = new FakeLedger();
  const p = payChallenge(store, ledger, NOW);
  ledger.txs.get(p.tx)!.closeTime = p.record.expiresAt + 1;
  const r = await redeem({ store, view: ledger, trust, payment: payload(p.accepted, p.tx, p.record.challenge, p.secret), resource: "/network", now: p.record.expiresAt + 2 });
  assert.deepEqual(r, { ok: false, reason: "payment landed after the challenge expired" });
});

test("once redeemed, only the payer can fetch again", async () => {
  const { store, file } = newStore();
  const ledger = new FakeLedger();
  const p = payChallenge(store, ledger, NOW);
  const ok = payload(p.accepted, p.tx, p.record.challenge, p.secret);
  assert.equal((await redeem({ store, view: ledger, trust, payment: ok, resource: "/network", now: NOW + 10 })).ok, true);

  // A restart keeps the redemption.
  const restarted = new ChallengeStore(file);
  const again = await redeem({ store: restarted, view: ledger, trust, payment: ok, resource: "/network", now: NOW + 20 });
  assert.equal(again.ok && again.again, true);

  // Another transaction or secret against the same challenge is refused.
  const other = await redeem({ store: restarted, view: ledger, trust, payment: payload(p.accepted, hex32(), p.record.challenge, p.secret), resource: "/network", now: NOW + 20 });
  assert.deepEqual(other, { ok: false, reason: "payment already used" });
});

test("a second presenter cannot redeem a payment the merchant already served, even after a restart", async () => {
  const { store, file } = newStore();
  const ledger = new FakeLedger();
  const p = payChallenge(store, ledger, NOW);
  const payer = payload(p.accepted, p.tx, p.record.challenge, p.secret);
  assert.equal((await redeem({ store, view: ledger, trust, payment: payer, resource: "/network", now: NOW + 10 })).ok, true);
  const restarted = new ChallengeStore(file);
  const attempt = (payment: PaymentPayload) => redeem({ store: restarted, view: ledger, trust, payment, resource: "/network", now: NOW + 20 });

  // Same transaction and challenge, without the payer's secret.
  assert.deepEqual(await attempt(payload(p.accepted, p.tx, p.record.challenge, hex32())), { ok: false, reason: "payment already used" });

  // The payer's transaction and secret under the second presenter's own challenge.
  const own = payChallenge(restarted, ledger, NOW);
  assert.deepEqual(await attempt(payload(own.accepted, p.tx, own.record.challenge, p.secret)), {
    ok: false,
    reason: "no payment with this challenge and secret in the transaction",
  });
});

test("a look-alike contract or an untrusted verifier is refused", async () => {
  const { store } = newStore();
  const ledger = new FakeLedger();
  const fake = payChallenge(store, ledger, NOW, { wallet: FAKE_WALLET });
  const r = await redeem({ store, view: ledger, trust, payment: payload(fake.accepted, fake.tx, fake.record.challenge, fake.secret), resource: "/network", now: NOW + 10 });
  assert.deepEqual(r, { ok: false, reason: "payer is not a trusted RUA wallet" });

  const p = payChallenge(store, ledger, NOW);
  ledger.code.set(WALLET, { ...ledger.code.get(WALLET)!, verifier: OTHER_VERIFIER });
  const r2 = await redeem({ store, view: ledger, trust, payment: payload(p.accepted, p.tx, p.record.challenge, p.secret), resource: "/network", now: NOW + 10 });
  assert.deepEqual(r2, { ok: false, reason: "wallet uses an untrusted verifier" });
});

test("wrong amounts, missing transfers and the wrong network are refused", async () => {
  const { store } = newStore();
  const ledger = new FakeLedger();
  const small = payChallenge(store, ledger, NOW, { amount: 999_999n });
  const r = await redeem({ store, view: ledger, trust, payment: payload(small.accepted, small.tx, small.record.challenge, small.secret), resource: "/network", now: NOW + 10 });
  assert.deepEqual(r, { ok: false, reason: "paid amount differs from the price" });

  const p = payChallenge(store, ledger, NOW);
  ledger.txs.get(p.tx)!.events.shift();
  const r2 = await redeem({ store, view: ledger, trust, payment: payload(p.accepted, p.tx, p.record.challenge, p.secret), resource: "/network", now: NOW + 10 });
  assert.deepEqual(r2, { ok: false, reason: "no matching token transfer to the merchant" });

  const mainnet = new FakeLedger("Public Global Stellar Network ; September 2015");
  const q = payChallenge(store, mainnet, NOW);
  const r3 = await redeem({ store, view: mainnet, trust, payment: payload(q.accepted, q.tx, q.record.challenge, q.secret), resource: "/network", now: NOW + 10 });
  assert.deepEqual(r3, { ok: false, reason: "merchant is reading the wrong network" });
});
