import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MAX_FEE, FeeTooHigh, RuaWallet, checkFee, parseMaxFee } from "../src/wallet.js";
import type { SpendProof } from "../src/proof.js";

const PROOF = { proof: { a: "00", b: "00", c: "00" } } as SpendProof;
const HASH = "ab".repeat(32);

/** A wallet over a stubbed client, recording whether anything was signed or sent. */
function stubWallet(fee: string | undefined, cap: bigint, signedFee = fee) {
  const calls = { signed: 0, sent: 0 };
  const tx = {
    built: fee === undefined ? undefined : { fee },
    signed: undefined as { fee?: string } | undefined,
    async sign() {
      calls.signed++;
      this.signed = { fee: signedFee };
    },
  };
  const server = {
    async sendTransaction() {
      calls.sent++;
      return { status: "PENDING", hash: HASH };
    },
    async getTransaction() {
      return { status: "SUCCESS" };
    },
  };
  const Wallet = RuaWallet as unknown as new (client: unknown, server: unknown, cap: bigint) => RuaWallet;
  const wallet = new Wallet({ pay: async () => tx }, server, cap);
  return { calls, pay: () => wallet.pay(1, "merchant", 1n, Buffer.alloc(32), PROOF) };
}

test("a payment fee at or under the cap is allowed", () => {
  assert.doesNotThrow(() => checkFee(39_755n, DEFAULT_MAX_FEE));
  assert.doesNotThrow(() => checkFee(DEFAULT_MAX_FEE, DEFAULT_MAX_FEE));
  assert.doesNotThrow(() => checkFee("1", DEFAULT_MAX_FEE));
});

test("a fee above the cap is refused", () => {
  // The fee the agent was charged for payment #0 on the first v2 deployment.
  assert.throws(() => checkFee(149_574_796n, DEFAULT_MAX_FEE), FeeTooHigh);
  assert.throws(() => checkFee(DEFAULT_MAX_FEE + 1n, DEFAULT_MAX_FEE), FeeTooHigh);
  assert.throws(() => checkFee(101n, 100n), /above this agent's cap of 100 stroops/);
});

test("a missing or unreadable fee estimate is refused", () => {
  for (const fee of [undefined, "", "0", "-5", "1.5", "abc", 0n]) {
    assert.throws(() => checkFee(fee, DEFAULT_MAX_FEE), /fee is unknown/);
  }
});

test("the fee cap setting is read strictly", () => {
  assert.equal(parseMaxFee(undefined), DEFAULT_MAX_FEE);
  assert.equal(parseMaxFee("  "), DEFAULT_MAX_FEE);
  assert.equal(parseMaxFee(" 50000 "), 50_000n);
  for (const bad of ["0", "-1", "1e9", "0x10", "1.5", "1 XLM", "ten"]) {
    assert.throws(() => parseMaxFee(bad), /AGENT_MAX_FEE/);
  }
});

test("pay sends when the fee is within the cap", async () => {
  const { calls, pay } = stubWallet("39215", DEFAULT_MAX_FEE);
  assert.equal(await pay(), HASH);
  assert.deepEqual(calls, { signed: 1, sent: 1 });
});

test("pay signs and sends nothing when the fee is over the cap or unknown", async () => {
  for (const fee of [String(DEFAULT_MAX_FEE + 1n), undefined, "0"]) {
    const { calls, pay } = stubWallet(fee, DEFAULT_MAX_FEE);
    await assert.rejects(pay, FeeTooHigh);
    assert.deepEqual(calls, { signed: 0, sent: 0 });
  }
});

test("pay sends nothing if signing raised the fee over the cap", async () => {
  const { calls, pay } = stubWallet("39215", DEFAULT_MAX_FEE, String(DEFAULT_MAX_FEE + 1n));
  await assert.rejects(pay, FeeTooHigh);
  assert.deepEqual(calls, { signed: 1, sent: 0 });
});
