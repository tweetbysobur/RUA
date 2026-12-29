import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prover } from "../src/agent/wasm.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const SHOP = "GDEOMT4TCHJLQE3DCQTZKQSE3JX62XQY4MJTWDLGLR36JCFU5K6A3VKV";
const OTHER = "GDSPWS3AC6W4RFV7TORKMJYCQKT77NS6TVKKYS6OO6YKV7HJR6YSHBFB";
const policy = { merchants: [SHOP], per_payment_limit: "10000000", budget: "50000000", task: "research data", salt: `00${"3a".repeat(31)}` };
const payment = {
  policy,
  network_passphrase: "Test SDF Network ; September 2015",
  wallet: "CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS",
  mandate: 1,
  merchant: SHOP,
  amount: "1000000",
  spent: "0",
  nonce: "0",
  seed: "07".repeat(32),
};
const call = await prover(read("../src/agent/prover.wasm"));

// Printed by `zkpay commitment` and `zkpay prove` for the same policy and payment.
test("the browser prover gives the same public values as zkpay", () => {
  assert.deepEqual(call("commitment", policy), { commitment: "0e234e89984793c43327c93e6f8e657fe5e7afb0e698d6b73709ae8a4bcde62b" });
  assert.throws(() => call("prove", payment), /proving key is not loaded/);
  call("load_key", read("../../keys/spend.pk"));
  const { proof, ...open } = call("prove", payment) as { proof: Record<string, string> };
  assert.deepEqual(open, { commitment: "0e234e89984793c43327c93e6f8e657fe5e7afb0e698d6b73709ae8a4bcde62b", context: "00d5f0ebd7053d938fdd8a15f5ac2af5b9b5667eb6e2ed5fda58b7da8e855294", merchant_id: "002c172a8d721d17d83d18525fab791a78a22cef687bb0b241766a1a45ffae80", amount: "1000000", spent: "0", nonce: "0" });
  assert.deepEqual([proof.a!.length, proof.b!.length, proof.c!.length], [128, 256, 128]);
});

test("no proof exists for a payment outside the rules", () => {
  assert.throws(() => call("prove", { ...payment, amount: "10000001" }), /over the per-payment limit/);
  assert.throws(() => call("prove", { ...payment, spent: "49500000" }), /over the mandate budget/);
  assert.throws(() => call("prove", { ...payment, merchant: OTHER }), /not on the approved list/);
});

test("rules that make no sense are refused", () => {
  assert.throws(() => call("commitment", { ...policy, merchants: [] }), /1 to 8 merchants/);
  assert.throws(() => call("commitment", { ...policy, merchants: ["GNOPE"] }), /not a Stellar/);
  assert.throws(() => call("commitment", { ...policy, budget: "1" }), /at most the budget/);
});
