import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { type AgentPolicy, checkAgainstPolicy } from "../src/agent-policy.js";
import { NETWORK, type PaymentRequirements } from "../src/payment.js";

const SHOP = Keypair.random().publicKey();
const PROCESSOR = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const ASSET = StrKey.encodeContract(Buffer.alloc(32, 2));

const policy: AgentPolicy = {
  maxAmountPerRequest: "3000000",
  merchants: [{ origin: "https://shop.example", payTo: [SHOP, PROCESSOR], maxAmount: "2000000" }],
};

const req = (r: Partial<PaymentRequirements> = {}): PaymentRequirements => ({
  scheme: "rua-zk",
  network: NETWORK,
  asset: ASSET,
  amount: "1000000",
  payTo: SHOP,
  maxTimeoutSeconds: 600,
  extra: { challenge: "ab".repeat(32), challengeExpiresAt: 2_000_000_000, resource: "/data" },
  ...r,
});

const url = "https://shop.example/data";

test("a listed origin asking a listed address within the ceiling is paid", () => {
  assert.doesNotThrow(() => checkAgainstPolicy(policy, url, url, req()));
  assert.doesNotThrow(() => checkAgainstPolicy(policy, url, url, req({ payTo: PROCESSOR, amount: "2000000" })));
});

test("an origin that is not listed is refused", () => {
  assert.throws(() => checkAgainstPolicy(policy, "https://evil.example/data", "https://evil.example/data", req()), /not on this agent's merchant list/);
});

test("a listed origin naming another address is refused", () => {
  assert.throws(() => checkAgainstPolicy(policy, url, url, req({ payTo: OTHER })), /does not know/);
});

test("prices above the origin's or the global ceiling are refused", () => {
  assert.throws(() => checkAgainstPolicy(policy, url, url, req({ amount: "2000001" })), /ceiling of 2000000/);
  const generous: AgentPolicy = { ...policy, merchants: [{ ...policy.merchants[0]!, maxAmount: "9000000" }] };
  assert.throws(() => checkAgainstPolicy(generous, url, url, req({ amount: "3000001" })), /ceiling of 3000000/);
});

test("a 402 for another resource or origin is refused", () => {
  assert.throws(() => checkAgainstPolicy(policy, url, "https://evil.example/data", req()), /another origin/);
  assert.throws(() => checkAgainstPolicy(policy, url, url, req({ extra: { ...req().extra, resource: "/other" } })), /another resource/);
});
