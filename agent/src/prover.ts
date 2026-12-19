import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env, fromRoot } from "./config.js";

const run = promisify(execFile);

export interface SpendProof {
  proof: { a: string; b: string; c: string };
  commitment: string;
  merchant_id: string;
  amount: string;
  spent_today: string;
}

/** Thrown when the private policy does not allow the payment. No proof exists for it. */
export class PolicyRefusal extends Error {}

/**
 * Prove a payment with the local zkpay binary. The policy file stays on this
 * machine; only the proof and public inputs come back.
 */
export async function prove(merchant: string, amount: bigint, spentToday: bigint): Promise<SpendProof> {
  const args = [
    "prove",
    "--pk", fromRoot(env("PROVING_KEY_PATH")),
    "--policy", fromRoot(env("POLICY_PATH")),
    "--merchant", merchant,
    "--amount", amount.toString(),
    "--spent-today", spentToday.toString(),
  ];
  try {
    const { stdout } = await run(fromRoot(env("ZKPAY_BIN")), args, { maxBuffer: 1 << 20 });
    return JSON.parse(stdout) as SpendProof;
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim() ?? "";
    const reason = stderr.replace(/^error:\s*/, "");
    if (/approved list|cap|above zero/.test(reason)) throw new PolicyRefusal(reason);
    throw new Error(`zkpay failed: ${reason || (err as Error).message}`);
  }
}
