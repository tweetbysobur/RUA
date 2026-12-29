/** Calls into the prover built from zk/browser. No DOM and no network, so it is unit tested. */
interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  load_key(at: number, len: number): number;
  commitment(at: number, len: number): number;
  prove(at: number, len: number): number;
}

export type Call = "load_key" | "commitment" | "prove";

export async function prover(wasm: BufferSource): Promise<(name: Call, input: Uint8Array | object) => unknown> {
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const api = instance.exports as unknown as Exports;
  return (name, input) => {
    const bytes = input instanceof Uint8Array ? input : new TextEncoder().encode(JSON.stringify(input));
    const at = api.alloc(bytes.length);
    new Uint8Array(api.memory.buffer).set(bytes, at);
    const out = api[name](at, bytes.length) >>> 0;
    const length = new DataView(api.memory.buffer).getUint32(out, true);
    const answer = JSON.parse(new TextDecoder().decode(new Uint8Array(api.memory.buffer, out + 4, length))) as { error?: string };
    if (answer.error) throw new Error(answer.error);
    return answer;
  };
}
