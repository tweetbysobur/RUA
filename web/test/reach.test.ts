import assert from "node:assert/strict";
import { test } from "node:test";
import { readChain, twice, within } from "../src/app/reach.ts";

const never = () => new Promise<never>(() => {});

test("a read that never answers fails with the given message", async () => {
  await assert.rejects(within(never(), 10, "too slow"), /too slow/);
  assert.equal(await within(Promise.resolve(7), 1000, "too slow"), 7);
});

test("one failure is retried, a second is reported", async () => {
  let runs = 0;
  let retries = 0;
  const failing = (times: number) => async () => {
    if (++runs <= times) throw new Error(`failure ${runs}`);
    return "read";
  };
  assert.equal(await twice(failing(1), () => retries++), "read");
  assert.deepEqual([runs, retries], [2, 1]);
  runs = 0;
  await assert.rejects(twice(failing(5), () => retries++), /failure 2/);
  assert.equal(runs, 2);
});

test("a chain read that hangs is tried twice, then says testnet did not answer", async () => {
  let runs = 0;
  await assert.rejects(readChain(() => (runs++, never()), undefined, 10), /did not answer/);
  assert.equal(runs, 2);
});
