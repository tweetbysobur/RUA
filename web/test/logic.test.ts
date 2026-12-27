import assert from "node:assert/strict";
import { test } from "node:test";
import type { PaidEvent } from "../src/alerts.ts";
import { agentsFrom, eventWindows, isLanding, mandateState, parseRoute, routeEntity, share, totalBy, windowPassed } from "../src/app/logic.ts";
import { siteWallet } from "../src/app/home.ts";
import { TESTNET_USDC, formatAmount, formatXlm, isContractId, parseAmount, setAssetUnit, unitFor } from "../src/ui/format.ts";
import { scene } from "../src/ui/scene.ts";

const mandate = (over: object = {}) => ({ id: 1, agent: "GA", status: 0, valid_from: 10n, valid_until: 100n, spent: 5n, nonce: 1n, ...over });

test("routes name the one entity they are about", () => {
  assert.equal(routeEntity(parseRoute("#/mandates/3")), "mandate:3");
  assert.equal(routeEntity(parseRoute("#/receipt/abc")), "payment:abc");
  assert.equal(routeEntity(parseRoute("#/agents/GA")), "agent:GA");
  assert.equal(routeEntity(parseRoute("#/mandates/new")), null);
  assert.equal(routeEntity(parseRoute("#/mandates")), null);
  assert.equal(routeEntity(parseRoute("#/")), null);
});

test("the landing page shows only without a dashboard route or a preset wallet", () => {
  assert.equal(isLanding("", false), true);
  assert.equal(isLanding("", true), false);
  assert.equal(isLanding("#home", true), true);
  assert.equal(isLanding("#how", false), true);
  assert.equal(isLanding("#/", false), false);
});

test("the clock decides expiry and scheduling, the chain decides the rest", () => {
  assert.equal(mandateState(mandate(), 50).label, "Active");
  assert.equal(mandateState(mandate(), 100).label, "Expired");
  assert.equal(mandateState(mandate(), 5).label, "Scheduled");
  assert.equal(mandateState(mandate({ status: 1 }), 50).label, "Paused");
  assert.equal(mandateState(mandate({ status: 2 }), 500).label, "Revoked");
  assert.equal(mandateState(mandate({ status: 3 }), 50).label, "Completed");
});

test("agents are grouped from mandates", () => {
  const [a, b] = agentsFrom([mandate({ id: 1 }), mandate({ id: 2, status: 2 }), mandate({ id: 3, agent: "GB", status: 2 })], 50);
  assert.deepEqual([a!.address, a!.mandates, a!.live, a!.spent, a!.payments], ["GA", [1, 2], 1, 10n, 2n]);
  assert.equal(b!.address, "GB");
});

test("spending totals keep exact stroops, largest first", () => {
  const paid = (merchant: string, amount: bigint): PaidEvent => ({ kind: "paid", at: 0, tx: "t", mandate: 1, merchant, amount, spent: 0n });
  const rows = totalBy([paid("A", 1n), paid("B", 5n), paid("A", 2n)], (p) => p.merchant);
  assert.deepEqual(rows.map((r) => [r.key, r.total, r.count]), [["B", 5n, 1], ["A", 3n, 2]]);
  assert.equal(share(3n, 5n), 60);
  assert.equal(share(0n, 0n), 0);
});

test("amounts round trip without floating point", () => {
  assert.equal(formatXlm(1n), "0.0000001 XLM");
  assert.equal(formatXlm(480_000_000n), "48 XLM");
  assert.equal(parseAmount("2.5"), 25_000_000n);
  assert.equal(unitFor("native"), "XLM");
  assert.equal(unitFor(TESTNET_USDC), "USDC");
  assert.equal(unitFor("USDC:GSOMEONEELSE"), "units");
  setAssetUnit("USDC");
  assert.equal(formatAmount(1_000_000n), "0.1 USDC");
  for (const bad of ["", "-1", "0", "1e3", "1.12345678"]) assert.throws(() => parseAmount(bad), bad);
  assert.equal(isContractId("C" + "A".repeat(55)), true);
  assert.equal(isContractId("G" + "A".repeat(55)), false);
});

test("an event scan starts inside the range RPC still keeps", () => {
  // The oldest ledger moves on between the health check and the query.
  const windows = eventWindows(1000, 26_000, 10_000);
  assert.deepEqual(windows, [1030, 11_030, 21_030]);
  assert.deepEqual(eventWindows(1000, 1010, 10_000), [1010]);
});

test("the window share follows the clock and stays between 0 and 1", () => {
  assert.equal(windowPassed(mandate(), 0), 0);
  assert.equal(windowPassed(mandate(), 55), 0.5);
  assert.equal(windowPassed(mandate(), 500), 1);
  assert.equal(windowPassed(mandate({ valid_until: 10n }), 10), 1);
});

test("a scene depends only on its seed and state", () => {
  const draw = (seed: string, gate: "open" | "shut") => scene({ seed, width: 360, height: 116, gate, walker: 0.5 });
  assert.equal(draw("1bf0", "open"), draw("1bf0", "open"));
  assert.notEqual(draw("1bf0", "open"), draw("1bf1", "open"));
  assert.notEqual(draw("1bf0", "open"), draw("1bf0", "shut"));
  assert.doesNotMatch(draw("1bf0", "open"), /NaN|undefined|Infinity/);
});

test("an account always leads to the same site wallet, the one the network deploys", () => {
  // Created on testnet by scripts/signin.mjs, 27 December 2026.
  assert.equal(siteWallet("GCUWVA5ZMRBLIZIDZYE2I3RRGJWSSOK7IFMMT754YRH434HZDW6TNOR2"), "CC4VMENY4R4VMF2K2WYLI747TADQKP64NAW6SW7RAXGDSCC4CJR2C3FK");
});
