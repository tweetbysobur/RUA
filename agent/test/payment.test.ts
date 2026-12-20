import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  NETWORK,
  SCHEME,
  X402_VERSION,
  type PaymentRequired,
  checkRequirements,
  decodeHeader,
  encodeHeader,
  selectRequirements,
} from "../src/payment.js";

const payTo = Keypair.random().publicKey();
const asset = StrKey.encodeContract(Buffer.alloc(32, 7));
const otherAsset = StrKey.encodeContract(Buffer.alloc(32, 8));
const valid = {
  scheme: SCHEME,
  network: NETWORK,
  asset,
  amount: "1000000",
  payTo,
  maxTimeoutSeconds: 600,
  extra: {},
};
const required: PaymentRequired = {
  x402Version: X402_VERSION,
  resource: { url: "http://localhost:4021/network", description: "snapshot" },
  accepts: [{ ...valid, scheme: "exact" }, { ...valid, asset: otherAsset }, valid],
};

test("headers round-trip as base64 JSON", () => {
  const header = encodeHeader(required);
  assert.match(header, /^[A-Za-z0-9+/]+=*$/);
  assert.deepEqual(decodeHeader(header), required);
});

test("rejects a header that is not base64", () => {
  assert.throws(() => decodeHeader("{not base64}"), /not base64/);
});

test("selects the RUA entry in the wallet's token", () => {
  assert.deepEqual(selectRequirements(required, asset), valid);
});

test("refuses when no entry matches the wallet's token or scheme", () => {
  assert.throws(() => selectRequirements({ ...required, accepts: [{ ...valid, scheme: "exact" }] }, asset), /does not accept/);
  assert.throws(() => selectRequirements(required, StrKey.encodeContract(Buffer.alloc(32, 9))), /does not accept/);
});

test("refuses other x402 versions", () => {
  assert.throws(() => selectRequirements({ ...required, x402Version: 1 }, asset), /version 1/);
});

test("rejects a payTo that is not a Stellar address", () => {
  assert.throws(() => checkRequirements({ ...valid, payTo: "not-an-address" }), /not a Stellar address/);
});

test("rejects zero, negative and fractional amounts", () => {
  for (const amount of ["0", "-5", "1.5", "01", ""]) {
    assert.throws(() => checkRequirements({ ...valid, amount }), Error, `amount ${amount}`);
  }
});
