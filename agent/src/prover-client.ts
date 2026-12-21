import { env } from "./config.js";
import { PolicyRefusal, type SpendProof } from "./proof.js";

/**
 * Ask the owner's policy prover for a proof. The agent never sees the policy:
 * it gets a proof for the mandate's next payment, or a bare refusal.
 */
export async function requestProof(mandateId: number, merchant: string, amount: bigint): Promise<SpendProof> {
  const res = await fetch(new URL("/prove", env("PROVER_URL")), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env("PROVER_TOKEN")}` },
    body: JSON.stringify({ mandate: mandateId, merchant, amount: amount.toString() }),
  });
  const body = (await res.json()) as SpendProof & { error?: string };
  if (res.status === 403) throw new PolicyRefusal(body.error ?? "refused by the owner's policy");
  if (!res.ok) throw new Error(`policy prover answered ${res.status}: ${body.error ?? "no reason given"}`);
  return body;
}
