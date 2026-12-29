import assert from "node:assert/strict";
import { test } from "node:test";
import type { FetchResult } from "../src/agent.js";
import { MAX_TURNS, type Message, type Model, type Shop, chatModel, modelSettings, runTask } from "../src/ai.js";

const A = "http://localhost:4021/network";
const REPORT = "http://localhost:4021/report";
let n = 0;
const call = (name: string, args: unknown): Message => ({
  role: "assistant",
  content: null,
  tool_calls: [{ id: `c${++n}`, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }],
});
const say = (content: string): Message => ({ role: "assistant", content });

/** A model that follows a script, and keeps what it was sent. */
function scripted(...replies: Message[]) {
  const sent: Message[][] = [];
  const model: Model = async (messages) => {
    sent.push(structuredClone(messages));
    return replies.length > 1 ? replies.shift()! : replies[0]!;
  };
  return { model, sent };
}
function shop(answer: (url: string) => FetchResult) {
  const bought: string[] = [];
  const s: Shop = {
    catalog: async () => "price list",
    buy: async (url) => (bought.push(url), answer(url)),
  };
  return { s, bought };
}
const paid = (body: string, status = 200): FetchResult => ({ status, body, paid: { hash: "aa", amount: 1n, payTo: "G", challenge: "c" } });
const refused: FetchResult = { status: 402, body: "", refused: "refused by the owner's policy" };

test("the model buys what it can, hears of a refusal and still answers", async () => {
  const { model, sent } = scripted(call("read_price_list", {}), call("buy", { url: A, reason: "ledger" }), call("buy", { url: REPORT, reason: "report" }), say("Ledger 5. No report."));
  const { s, bought } = shop((url) => (url === REPORT ? refused : paid('{"ledger":5}')));
  const r = await runTask("task", model, s);
  assert.equal(r.answer, "Ledger 5. No report.");
  assert.deepEqual(bought, [A, REPORT]);
  assert.deepEqual(r.purchases.map((p) => p.outcome), ["bought", "refused"]);
  assert.match(sent.at(-1)!.at(-1)!.content!, /^Refused/);
  // It has the price list and the wallet's record before it says anything.
  assert.deepEqual(sent[0]!.slice(-2).map((m) => m.content), ["price list", "There is no wallet record here."]);
  const { model: asked, sent: heard } = scripted(say("Mandate 2."));
  await runTask("task", asked, { ...s, wallet: async () => "balance 5" });
  assert.equal(heard[0]!.at(-1)!.content, "balance 5");
});

test("one item is never paid for twice, and a refusal is never retried", async () => {
  const { model } = scripted(call("buy", { url: A }), call("buy", { url: A }), call("buy", { url: REPORT }), call("buy", { url: REPORT }), say("done"));
  const { s, bought } = shop((url) => (url === REPORT ? refused : paid("data")));
  await runTask("task", model, s);
  assert.deepEqual(bought, [A, REPORT]);
});

test("a payment with an unknown outcome ends the run", async () => {
  const { model, sent } = scripted(call("buy", { url: A }));
  const broken: Shop = { catalog: async () => "", buy: async () => Promise.reject(new Error("still unknown")) };
  await assert.rejects(runTask("task", model, broken), /still unknown/);
  assert.equal(sent.length, 1);
  await assert.rejects(runTask("task", scripted(call("buy", { url: A })).model, shop(() => paid("", 500)).s), /paid in aa/);
});

test("bad tool calls buy nothing and the run always ends", async () => {
  const { model, sent } = scripted(call("buy", "not json"), call("buy", { url: "report" }), call("send_money", { to: "me" }));
  const { s, bought } = shop(() => paid("data"));
  const r = await runTask("task", model, s);
  assert.deepEqual([bought.length, r.purchases.length, sent.length], [0, 0, MAX_TURNS]);
  assert.match(r.answer, /Stopped/);
});

test("model settings need https and a key, except on this machine", () => {
  const ok = { AI_BASE_URL: "https://ai.example/v1/", AI_MODEL: "m", AI_API_KEY: "k" };
  assert.deepEqual(modelSettings(ok), { baseUrl: "https://ai.example/v1", model: "m", key: "k" });
  assert.throws(() => modelSettings({}), /ai\.env/);
  assert.throws(() => modelSettings({ ...ok, AI_API_KEY: "" }), /AI_API_KEY/);
  assert.throws(() => modelSettings({ ...ok, AI_BASE_URL: "http://ai.example/v1" }), /https/);
  assert.equal(modelSettings({ AI_BASE_URL: "http://localhost:11434/v1", AI_MODEL: "m" }).key, undefined);
});

test("a busy AI service is asked once more, and errors never show the key", async () => {
  const answers = [new Response("", { status: 429 }), Response.json({ choices: [{ message: say("hi") }] })];
  const settings = { baseUrl: "https://ai.example", model: "m", key: "secret-key" };
  const busy = chatModel(settings, (async () => answers.shift()!) as typeof fetch, 0);
  assert.equal((await busy([], [])).content, "hi");
  const denied = chatModel(settings, (async () => new Response("bad secret-key", { status: 401 })) as typeof fetch, 0);
  await assert.rejects(denied([], []), (e: Error) => /401/.test(e.message) && !e.message.includes("secret-key"));
});
