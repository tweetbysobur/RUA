import assert from "node:assert/strict";
import { test } from "node:test";
import { UNREACHABLE, patient, send } from "../src/app/lost.ts";

const now = async () => {};
const RPC = "https://rpc.example";
const failing = (times: number) => {
  const calls: string[] = [];
  const ask = (async (url: string) => {
    calls.push(url);
    if (calls.length <= times) throw new TypeError("Failed to fetch");
    return new Response("ok");
  }) as unknown as typeof fetch;
  return { ask, calls };
};

test("a lost read is asked again, and says so in plain words when it stays lost", async () => {
  const some = failing(3);
  assert.equal(await (await patient(some.ask, RPC, now)(RPC, { body: "read" })).text(), "ok");
  assert.equal(some.calls.length, 4);
  const all = failing(99);
  await assert.rejects(patient(all.ask, RPC, now)(RPC), new RegExp(UNREACHABLE));
  assert.equal(all.calls.length, 4);
});

test("a send, and a request to another site, are never repeated here", async () => {
  const sending = failing(99);
  await assert.rejects(patient(sending.ask, RPC, now)(RPC, { body: '{"method":"sendTransaction"}' }));
  assert.equal(sending.calls.length, 1);
  const other = failing(99);
  await assert.rejects(patient(other.ask, RPC, now)("https://shop.example"), /Failed to fetch/);
  assert.equal(other.calls.length, 1);
});

test("a lost send leaves the answer to the ledger, a refused one says no money moved", async () => {
  const answers = (list: (string | null)[]) => async () => {
    const status = list.shift();
    if (!status) throw new Error(UNREACHABLE);
    return { status };
  };
  await send(answers(["PENDING"]), now);
  await send(answers([null, "DUPLICATE"]), now);
  await send(answers([null, "ERROR"]), now);
  await send(answers([null, null, null, null]), now);
  await send(answers(["TRY_AGAIN_LATER", "PENDING"]), now);
  await assert.rejects(send(answers(["ERROR"]), now), /No money moved/);
});
