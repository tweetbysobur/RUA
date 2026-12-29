/** Runs the prover off the page's own thread, so the page never freezes. The rules only travel between the two. */
import keyUrl from "../../../keys/spend.pk?url";
import wasmUrl from "./prover.wasm?url";
import { type Call, prover } from "./wasm";

const read = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The prover did not load. Check your connection and try again.");
  return new Uint8Array(await res.arrayBuffer());
};
const once = <T>(make: () => Promise<T>) => {
  let made: Promise<T> | undefined;
  return () => (made ??= make().catch((err) => ((made = undefined), Promise.reject(err))));
};
const ready = once(async () => prover(await read(wasmUrl)));
const withKey = once(async () => {
  const [call, key] = await Promise.all([ready(), read(keyUrl)]);
  call("load_key", key);
  return call;
});

self.onmessage = async ({ data }: MessageEvent<{ id: number; name: Call; input: object }>) => {
  try {
    const call = await (data.name === "prove" ? withKey() : ready());
    self.postMessage({ id: data.id, answer: call(data.name, data.input) });
  } catch (err) {
    self.postMessage({ id: data.id, error: (err as Error).message });
  }
};
