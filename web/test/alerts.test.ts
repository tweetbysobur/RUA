import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_THRESHOLDS, type PaidEvent, computeAlerts } from "../src/alerts.ts";

const paid = (n: number, at: number, merchant = "SHOP", amount = 1n, spent = BigInt(n + 1)): PaidEvent => ({
  kind: "paid",
  at,
  tx: `tx${n}`,
  mandate: 1,
  merchant,
  amount,
  spent,
});

test("a burst of payments raises one actionable alert", () => {
  const list = [0, 60, 120, 180, 240, 300].map((at, i) => paid(i, at));
  const bursts = computeAlerts(list, [], []).filter((a) => a.id.startsWith("burst"));
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0]!.level, "action");
  // Spread out, no burst.
  const slow = [0, 900, 1800, 2700, 3600].map((at, i) => paid(i, at));
  assert.equal(computeAlerts(slow, [], []).filter((a) => a.id.startsWith("burst")).length, 0);
});

test("the first payment to each merchant is noted once", () => {
  const list = [paid(0, 0, "A"), paid(1, 10, "A"), paid(2, 20, "B")];
  assert.equal(computeAlerts(list, [], []).filter((a) => a.id.startsWith("first")).length, 2);
});

test("repeated refusals and lockouts from the prover raise alerts", () => {
  const prover = [1, 2, 3].map((at) => ({ at, token: "agent-a", kind: "refused" })).concat([{ at: 4, token: "agent-a", kind: "locked" }]);
  const alerts = computeAlerts([], [], prover);
  assert.ok(alerts.some((a) => a.id.startsWith("ref-agent-a")));
  assert.ok(alerts.some((a) => a.id.startsWith("lock-agent-a")));
});

test("a recovery start is always actionable", () => {
  const alerts = computeAlerts([], [{ kind: "recovery_started", at: 5, tx: "t", detail: "New owner G..." }], []);
  assert.equal(alerts[0]?.level, "action");
});

test("a recovery that was cancelled or finished no longer asks for action", () => {
  const started = { kind: "recovery_started" as const, at: 5, tx: "s", detail: "New owner G..." };
  for (const kind of ["recovery_cancelled", "owner_changed"] as const) {
    const alerts = computeAlerts([], [started, { kind, at: 9, tx: "e", detail: "ended" }], []);
    assert.ok(alerts.every((a) => a.level === "info"), kind);
    assert.ok(alerts.every((a) => !a.detail.includes("cancel it")));
  }
  // An earlier cancel does not end a later recovery.
  const later = computeAlerts([], [{ kind: "recovery_cancelled", at: 1, tx: "e", detail: "" }, started], []);
  assert.ok(later.some((a) => a.level === "action"));
});

test("fast budget use needs the owner's local budget and stays informational about its source", () => {
  const list = [paid(0, 100, "A", 6n, 6n)];
  assert.equal(computeAlerts(list, [], [], DEFAULT_THRESHOLDS).filter((a) => a.id.startsWith("burn")).length, 0);
  const alerts = computeAlerts(list, [], [], DEFAULT_THRESHOLDS, { 1: { budget: 10n, validFrom: 0, validUntil: 1000 } });
  assert.equal(alerts.filter((a) => a.id.startsWith("burn")).length, 1);
});

test("alerts never carry an action that changes anything", () => {
  // Alerts are plain data: no functions, nothing that could call a contract.
  const alerts = computeAlerts([0, 1, 2, 3, 4].map((at, i) => paid(i, at)), [], []);
  for (const a of alerts) for (const v of Object.values(a)) assert.notEqual(typeof v, "function");
});
