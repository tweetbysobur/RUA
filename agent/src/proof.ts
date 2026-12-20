import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** What zkpay prints for one payment proof. */
export interface SpendProof {
  proof: { a: string; b: string; c: string };
  commitment: string;
  merchant_id: string;
  amount: string;
  spent_today: string;
  nonce: string;
}

/** The private policy does not allow the payment, so no proof exists for it. */
export class PolicyRefusal extends Error {}

export interface ProverPaths {
  zkpay: string;
  provingKey: string;
  policy: string;
}

/** Prove one payment with the zkpay binary. Runs where the policy file is. */
export async function proveWithZkpay(
  paths: ProverPaths,
  merchant: string,
  amount: bigint,
  spentToday: bigint,
  nonce: bigint,
): Promise<SpendProof> {
  const args = [
    "prove",
    "--pk", paths.provingKey,
    "--policy", paths.policy,
    "--merchant", merchant,
    "--amount", amount.toString(),
    "--spent-today", spentToday.toString(),
    "--nonce", nonce.toString(),
  ];
  try {
    const { stdout } = await run(paths.zkpay, args, { maxBuffer: 1 << 20 });
    return JSON.parse(stdout) as SpendProof;
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim() ?? "";
    const reason = stderr.replace(/^error:\s*/, "");
    if (/approved list|cap|above zero/.test(reason)) throw new PolicyRefusal(reason);
    throw new Error(`zkpay failed: ${reason || (err as Error).message}`);
  }
}
