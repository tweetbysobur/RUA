import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MAX_FEE, FeeTooHigh, checkFee } from "../src/wallet.js";

test("a payment fee at or under the cap is allowed", () => {
  assert.doesNotThrow(() => checkFee(39_755n, DEFAULT_MAX_FEE));
  assert.doesNotThrow(() => checkFee(DEFAULT_MAX_FEE, DEFAULT_MAX_FEE));
});

test("a fee above the cap is refused before signing", () => {
  // The fee the agent was charged for payment #0 on the first v2 deployment.
  assert.throws(() => checkFee(149_574_796n, DEFAULT_MAX_FEE), FeeTooHigh);
  assert.throws(() => checkFee(101n, 100n), /above this agent's cap of 100 stroops/);
});
