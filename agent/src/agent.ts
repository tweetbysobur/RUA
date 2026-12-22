import { randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { checkAgainstPolicy, fetchListed, loadAgentPolicy } from "./agent-policy.js";
import { env, fromRoot } from "./config.js";
import {
  HEADER_REQUIRED,
  HEADER_RESPONSE,
  HEADER_SIGNATURE,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
  type SettleResponse,
  decodeHeader,
  encodeHeader,
  paymentReference,
  selectRequirements,
} from "./payment.js";
import { PolicyRefusal } from "./proof.js";
import { requestProof } from "./prover-client.js";
import type { Receipt } from "./receipt.js";
import { DEFAULT_MAX_FEE, FeeTooHigh, PaymentPending, RuaWallet } from "./wallet.js";

export type Log = (line: string) => void;

export interface FetchResult {
  status: number;
  body: string;
  paid?: { hash: string; amount: bigint; payTo: string; challenge: string };
  settlement?: SettleResponse;
  receipt?: Receipt;
  refused?: string;
}

/** Seconds a challenge must still have left before the agent pays for it. */
const MIN_CHALLENGE_SECONDS = 30;

/**
 * A payment was sent but did not confirm in time. Wait longer, then ask the
 * wallet whether the reference was used. Never pays again without knowing.
 */
export async function settlePending(
  hash: string,
  reference: Buffer,
  wallet: Pick<RuaWallet, "confirm" | "referenceUsed">,
): Promise<string> {
  try {
    return await wallet.confirm(hash, 120);
  } catch (err) {
    if (!(err instanceof PaymentPending)) throw err;
  }
  if (await wallet.referenceUsed(reference)) return hash;
  throw new Error(`payment ${hash} is still unknown. Not paying again; check it before retrying.`);
}

/**
 * Fetch a resource. On an x402 402, get a proof from the owner's policy
 * prover, pay through the RUA wallet with a hash-locked reference and retry
 * with PAYMENT-SIGNATURE. If the policy does not allow the payment, nothing
 * is sent on chain.
 */
export async function payAndFetch(requested: string, log: Log = () => {}): Promise<FetchResult> {
  const policy = loadAgentPolicy(fromRoot(env("AGENT_POLICY")));
  const mandateId = Number(env("RUA_MANDATE_ID"));
  let first: Response;
  let url: string;
  try {
    ({ res: first, url } = await fetchListed(policy, requested));
  } catch (err) {
    log(`not paying: ${(err as Error).message}`);
    return { status: 0, body: "", refused: (err as Error).message };
  }
  if (first.status !== 402) return { status: first.status, body: await first.text() };

  const header = first.headers.get(HEADER_REQUIRED);
  const required = header ? decodeHeader<PaymentRequired>(header) : ((await first.json()) as PaymentRequired);
  const requirements = selectRequirements(required, env("TOKEN_ID"));
  try {
    checkAgainstPolicy(policy, url, required.resource.url, requirements);
  } catch (err) {
    log(`not paying: ${(err as Error).message}`);
    return { status: 402, body: "", refused: (err as Error).message };
  }
  const { challenge, challengeExpiresAt } = requirements.extra;
  if (challengeExpiresAt - Date.now() / 1000 < MIN_CHALLENGE_SECONDS) throw new Error("the merchant's challenge is about to expire");
  const amount = BigInt(requirements.amount);
  log(`402 from merchant: ${required.resource.description ?? required.resource.url}, price ${requirements.amount} to ${requirements.payTo}`);

  // Only this agent knows the secret. The chain sees sha256(challenge + secret).
  const secret = randomBytes(32).toString("hex");
  const reference = paymentReference(challenge, secret);

  const maxFee = process.env.AGENT_MAX_FEE?.trim() ? BigInt(process.env.AGENT_MAX_FEE.trim()) : DEFAULT_MAX_FEE;
  const wallet = await RuaWallet.connect(env("WALLET_ID"), Keypair.fromSecret(env("AGENT_SECRET")), maxFee);
  log("asking the owner's policy prover for a proof");

  // A proof is for the mandate's current payment slot and total spent. If
  // another payment lands first, the proof goes stale and the wallet rejects
  // it (contract error #3) before any money moves, so ask once more.
  let hash: string | undefined;
  for (let attempt = 1; !hash; attempt++) {
    let proof;
    try {
      proof = await requestProof(mandateId, requirements.payTo, amount);
    } catch (err) {
      if (err instanceof PolicyRefusal) {
        log("the owner's policy refused this payment. No transaction sent.");
        return { status: 402, body: "", refused: err.message };
      }
      throw err;
    }
    log(`proof ready for payment #${proof.nonce} of mandate ${mandateId}, sending pay() to the wallet contract`);
    try {
      hash = await wallet.pay(mandateId, requirements.payTo, amount, reference, proof);
    } catch (err) {
      if (err instanceof FeeTooHigh) {
        log(`not paying: the ${err.message}. No transaction sent.`);
        return { status: 402, body: "", refused: err.message };
      }
      if (err instanceof PaymentPending) {
        log("payment sent but not confirmed yet, waiting before doing anything else");
        hash = await settlePending(err.hash, reference, wallet);
        break;
      }
      if (attempt >= 2 || !/Error\(Contract, #3\)/.test((err as Error).message)) throw err;
      log("proof went stale before it landed, asking for a fresh one");
    }
  }
  log(`paid on chain, tx ${hash}`);

  const payment: PaymentPayload = {
    x402Version: X402_VERSION,
    resource: required.resource,
    accepted: requirements,
    payload: { transaction: hash, challenge, secret },
  };
  const second = await fetch(url, { headers: { [HEADER_SIGNATURE]: encodeHeader(payment) }, redirect: "error" });
  const response = second.headers.get(HEADER_RESPONSE);
  const settlement = response ? decodeHeader<SettleResponse>(response) : undefined;
  return {
    status: second.status,
    body: await second.text(),
    paid: { hash, amount, payTo: requirements.payTo, challenge },
    ...(settlement ? { settlement } : {}),
    ...(settlement?.extra?.receipt ? { receipt: settlement.extra.receipt as Receipt } : {}),
  };
}

/**
 * What someone who copied a payment from the ledger can try: present its
 * transaction hash with a challenge of their own and a guessed secret.
 */
export async function presentCopiedPayment(url: string, tx: string): Promise<{ status: number; error?: string }> {
  const first = await fetch(url);
  const header = first.headers.get(HEADER_REQUIRED);
  if (first.status !== 402 || !header) return { status: first.status };
  const required = decodeHeader<PaymentRequired>(header);
  const accepted = required.accepts[0]!;
  const payment: PaymentPayload = {
    x402Version: X402_VERSION,
    accepted,
    payload: { transaction: tx, challenge: accepted.extra.challenge, secret: randomBytes(32).toString("hex") },
  };
  const second = await fetch(url, { headers: { [HEADER_SIGNATURE]: encodeHeader(payment) }, redirect: "error" });
  const body = (await second.json().catch(() => ({}))) as { error?: string };
  return { status: second.status, ...(body.error ? { error: body.error } : {}) };
}
