import { Keypair } from "@stellar/stellar-sdk";
import { env } from "./config.js";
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
  selectRequirements,
} from "./payment.js";
import { PolicyRefusal } from "./proof.js";
import { requestProof } from "./prover-client.js";
import { RuaWallet } from "./wallet.js";

export type Log = (line: string) => void;

export interface FetchResult {
  status: number;
  body: string;
  paid?: { hash: string; amount: bigint; payTo: string };
  settlement?: SettleResponse;
  refused?: string;
}

/**
 * Fetch a resource. On an x402 402, get a proof from the owner's policy
 * prover, pay through the RUA wallet and retry with PAYMENT-SIGNATURE. If the
 * policy does not allow the payment, nothing is sent on chain.
 */
export async function payAndFetch(url: string, log: Log = () => {}): Promise<FetchResult> {
  const first = await fetch(url);
  if (first.status !== 402) return { status: first.status, body: await first.text() };

  const header = first.headers.get(HEADER_REQUIRED);
  const required = header ? decodeHeader<PaymentRequired>(header) : ((await first.json()) as PaymentRequired);
  const requirements = selectRequirements(required, env("TOKEN_ID"));
  const amount = BigInt(requirements.amount);
  log(`402 from merchant: ${required.resource.description ?? required.resource.url}, price ${requirements.amount} to ${requirements.payTo}`);

  const wallet = await RuaWallet.connect(env("WALLET_ID"), Keypair.fromSecret(env("AGENT_SECRET")));
  log("asking the owner's policy prover for a proof");

  // A proof is for the wallet's current payment slot and day total. If
  // another payment lands first, the proof goes stale and the wallet rejects
  // it (contract error #3) before any money moves, so ask once more.
  let hash: string | undefined;
  for (let attempt = 1; !hash; attempt++) {
    let proof;
    try {
      proof = await requestProof(requirements.payTo, amount);
    } catch (err) {
      if (err instanceof PolicyRefusal) {
        log("the owner's policy refused this payment. No transaction sent.");
        return { status: 402, body: "", refused: err.message };
      }
      throw err;
    }
    log(`proof ready for payment #${proof.nonce}, sending pay() to the wallet contract`);
    try {
      hash = await wallet.pay(requirements.payTo, amount, proof);
    } catch (err) {
      if (attempt >= 2 || !/Error\(Contract, #3\)/.test((err as Error).message)) throw err;
      log("proof went stale before it landed, asking for a fresh one");
    }
  }
  log(`paid on chain, tx ${hash}`);

  const payment: PaymentPayload = {
    x402Version: X402_VERSION,
    resource: required.resource,
    accepted: requirements,
    payload: { transaction: hash },
  };
  const second = await fetch(url, { headers: { [HEADER_SIGNATURE]: encodeHeader(payment) } });
  const response = second.headers.get(HEADER_RESPONSE);
  return {
    status: second.status,
    body: await second.text(),
    paid: { hash, amount, payTo: requirements.payTo },
    settlement: response ? decodeHeader<SettleResponse>(response) : undefined,
  };
}
