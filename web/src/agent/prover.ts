/** The private rules, their public code, and payment proofs. All of it happens in this browser. */
import type { SpendProof } from "@agent/proof";
import { toHex } from "@agent/constants";
import type { Call } from "./wasm";

/** The same file `zkpay new-policy` writes. */
export interface PolicyFile {
  merchants: string[];
  per_payment_limit: string;
  budget: string;
  task: string;
  salt: string;
}

const waiting = new Map<number, { resolve(v: never): void; reject(e: Error): void }>();
let worker: Worker | undefined;
let calls = 0;

function ask<T>(name: Call, input: object): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; answer: never; error?: string }>) => {
      const w = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) w?.reject(new Error(data.error));
      else w?.resolve(data.answer);
    };
    worker.onerror = () => {
      for (const w of waiting.values()) w.reject(new Error("The prover stopped. Try again."));
      waiting.clear();
      worker = undefined;
    };
  }
  const id = ++calls;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ id, name, input });
  });
}

export const randomHex = (bytes: number) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** 248 random bits, always a valid field element. Without the salt nobody can guess the rules from their code. */
export const newSalt = () => `00${randomHex(31)}`;

export const commitmentOf = async (policy: PolicyFile) => (await ask<{ commitment: string }>("commitment", policy)).commitment;

export interface ProofRequest {
  policy: PolicyFile;
  network_passphrase: string;
  wallet: string;
  mandate: number;
  merchant: string;
  amount: string;
  spent: string;
  nonce: string;
}

export const prove = (request: ProofRequest) => ask<SpendProof>("prove", { ...request, seed: randomHex(32) });

/** The prover's own words when the rules do not allow a payment. */
export const isRefusal = (message: string) => /approved list|over the per-payment limit|over the mandate budget/.test(message);
