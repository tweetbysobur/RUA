import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** What zkpay prints for one payment proof. */
export interface SpendProof {
  proof: { a: string; b: string; c: string };
  commitment: string;
  context: string;
  merchant_id: string;
  amount: string;
  spent: string;
  nonce: string;
}

/** Which mandate of which wallet on which network a proof is for. */
export interface ProofTarget {
  networkPassphrase: string;
  wallet: string;
  mandate: number;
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
  target: ProofTarget,
  merchant: string,
  amount: bigint,
  spent: bigint,
  nonce: bigint,
): Promise<SpendProof> {
  const args = [
    "prove",
    "--pk", paths.provingKey,
    "--policy", paths.policy,
    "--network-passphrase", target.networkPassphrase,
    "--wallet", target.wallet,
    "--mandate", String(target.mandate),
    "--merchant", merchant,
    "--amount", amount.toString(),
    "--spent", spent.toString(),
    "--nonce", nonce.toString(),
  ];
  try {
    const { stdout } = await run(paths.zkpay, args, { maxBuffer: 1 << 20 });
    return JSON.parse(stdout) as SpendProof;
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim() ?? "";
    const reason = stderr.replace(/^error:\s*/, "");
    if (/approved list|limit|budget|above zero/.test(reason)) throw new PolicyRefusal(reason);
    throw new Error(`zkpay failed: ${reason || (err as Error).message}`);
  }
}

/** Commitment of a policy file, from zkpay. */
export async function commitmentOf(paths: Pick<ProverPaths, "zkpay" | "policy">): Promise<string> {
  const { stdout } = await run(paths.zkpay, ["commitment", "--policy", paths.policy]);
  return stdout.trim();
}
