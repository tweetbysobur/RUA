import assert from "node:assert/strict";
import { test } from "node:test";
import { type Turn, earlier, reopened } from "../src/agent/chats.ts";

const done: Turn = { question: "Ledger?", ai: true, purchases: [], answer: "Ledger 5." };

test("the model hears what was really bought and refused, and nothing that failed", () => {
  const turn: Turn = { ...done, purchases: [{ url: "a", outcome: "bought", detail: "tx", data: { ledger: 5 } }, { url: "b", outcome: "refused", detail: "over the limit" }] };
  const got = earlier([{ question: "Broken", ai: true, purchases: [], error: "no answer" }, turn], () => "Network snapshot");
  assert.deepEqual(got.map((m) => m.role), ["user", "assistant", "tool", "tool", "assistant"]);
  assert.deepEqual([got[2]!.content, got[3]!.content, got[4]!.content], ['{"item":"Network snapshot","data":{"ledger":5}}', "Refused by the wallet's rules. Nothing was paid.", "Ledger 5."]);
  assert.deepEqual(got[1]!.tool_calls!.map((c) => c.id), [got[2]!.tool_call_id, got[3]!.tool_call_id]);
  // The model must not learn which rule stopped it.
  assert.ok(!JSON.stringify(got).includes("over the limit"));
  assert.equal(earlier(Array(9).fill(done), String).length, 6);
});

test("a chat cut off in the middle does not claim an outcome", () => {
  const [, cut] = reopened({ id: 1, turns: [done, { question: "Fees?", ai: true, busy: true, purchases: [] }] }).turns;
  assert.equal(cut!.busy, false);
  assert.match(cut!.error!, /Look in Payments/);
});
