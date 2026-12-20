import { Keypair } from "@stellar/stellar-sdk";
import { env } from "./config.js";
import { PAYMENT_HEADER, parsePaymentRequired } from "./payment.js";
import { PolicyRefusal } from "./proof.js";
import { requestProof } from "./prover-client.js";
import { RuaWallet } from "./wallet.js";

export type Log = (line: string) => void;

export interface FetchResult {
  status: number;
  body: string;
  paid?: { hash: string; amount: bigint; payTo: string };
  refused?: string;
}

/**
 * Fetch a resource. If the merchant answers 402, get a proof from the owner's
 * policy prover, pay through the RUA wallet and retry with the receipt. If the
 * policy does not allow the payment, nothing is sent on chain.
 */
export async function payAndFetch(url: string, log: Log = () => {}): Promise<FetchResult> {
  const first = await fetch(url);
  if (first.status !== 402) return { status: first.status, body: await first.text() };

  const request = parsePaymentRequired(await first.json());
  const token = env("TOKEN_ID");
  if (request.asset !== token) throw new Error(`merchant wants ${request.asset}, this wallet holds ${token}`);
  const amount = BigInt(request.amount);
  log(`402 from merchant: ${request.description || request.resource}, price ${request.amount} to ${request.payTo}`);

  const wallet = await RuaWallet.connect(env("WALLET_ID"), Keypair.fromSecret(env("AGENT_SECRET")));
  log("asking the owner's policy prover for a proof");

  let proof;
  try {
    proof = await requestProof(request.payTo, amount);
  } catch (err) {
    if (err instanceof PolicyRefusal) {
      log(`the owner's policy refused this payment. No transaction sent.`);
      return { status: 402, body: "", refused: err.message };
    }
    throw err;
  }
  log(`proof ready for payment #${proof.nonce}, sending pay() to the wallet contract`);
  const hash = await wallet.pay(request.payTo, amount, proof);
  log(`paid on chain, tx ${hash}`);

  const second = await fetch(url, { headers: { [PAYMENT_HEADER]: hash } });
  return { status: second.status, body: await second.text(), paid: { hash, amount, payTo: request.payTo } };
}
