import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { parsePaymentRequired } from "../src/payment.js";

const payTo = Keypair.random().publicKey();
const asset = StrKey.encodeContract(Buffer.alloc(32, 7));
const valid = {
  scheme: "rua-zk",
  network: "stellar:testnet",
  asset,
  payTo,
  amount: "1000000",
  resource: "/network",
  description: "snapshot",
};

test("accepts a well-formed payment request", () => {
  assert.deepEqual(parsePaymentRequired(valid), valid);
});

test("rejects other payment schemes", () => {
  assert.throws(() => parsePaymentRequired({ ...valid, scheme: "exact" }), /does not accept RUA/);
});

test("rejects a payTo that is not a Stellar address", () => {
  assert.throws(() => parsePaymentRequired({ ...valid, payTo: "not-an-address" }), /not a Stellar address/);
});

test("rejects an asset that is not a contract", () => {
  assert.throws(() => parsePaymentRequired({ ...valid, asset: payTo }), /not a token contract/);
});

test("rejects zero, negative and fractional amounts", () => {
  for (const amount of ["0", "-5", "1.5", "01", ""]) {
    assert.throws(() => parsePaymentRequired({ ...valid, amount }), Error, `amount ${amount}`);
  }
});
