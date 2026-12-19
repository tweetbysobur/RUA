import { StrKey, humanizeEvents, rpc } from "@stellar/stellar-sdk";

/** Body of a 402 response from a merchant that accepts RUA payments. */
export interface PaymentRequired {
  scheme: "rua-zk";
  network: string;
  /** Token contract to pay in. */
  asset: string;
  /** Merchant address that must receive the funds. */
  payTo: string;
  /** Price in the token's smallest unit, as a decimal string. */
  amount: string;
  resource: string;
  description: string;
}

/** Header the agent sends on retry, holding the payment transaction hash. */
export const PAYMENT_HEADER = "x-payment";

export function parsePaymentRequired(body: unknown): PaymentRequired {
  const b = body as Partial<PaymentRequired>;
  if (b?.scheme !== "rua-zk") throw new Error("merchant does not accept RUA payments");
  for (const key of ["network", "asset", "payTo", "amount", "resource"] as const) {
    if (typeof b[key] !== "string" || !b[key]) throw new Error(`payment request is missing ${key}`);
  }
  if (!StrKey.isValidEd25519PublicKey(b.payTo!) && !StrKey.isValidContract(b.payTo!)) throw new Error("payTo is not a Stellar address");
  if (!StrKey.isValidContract(b.asset!)) throw new Error("asset is not a token contract");
  if (!/^[1-9][0-9]*$/.test(b.amount!)) throw new Error("amount must be a positive integer");
  return b as PaymentRequired;
}

export interface VerifiedPayment {
  hash: string;
  wallet: string;
  amount: bigint;
  ledger: number;
}

function amountOf(data: unknown): bigint | null {
  if (typeof data === "bigint") return data;
  if (data && typeof data === "object" && "amount" in data) {
    const a = (data as { amount: unknown }).amount;
    return typeof a === "bigint" ? a : null;
  }
  return null;
}

/**
 * Check on the ledger that `hash` is a successful RUA payment of at least
 * `expected.amount` of `expected.asset` to `expected.payTo`, made within
 * `maxAgeSeconds`. The token's own transfer event is the proof of funds; the
 * wallet's `paid` event shows it went through a RUA policy check.
 */
export async function verifyPayment(
  server: rpc.Server,
  hash: string,
  expected: Pick<PaymentRequired, "asset" | "payTo" | "amount">,
  maxAgeSeconds = 600,
): Promise<VerifiedPayment> {
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw new Error("payment header is not a transaction hash");
  const tx = await server.getTransaction(hash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction is ${tx.status.toLowerCase()}`);
  if (tx.latestLedgerCloseTime - tx.createdAt > maxAgeSeconds) throw new Error("payment is too old");

  const events = humanizeEvents(tx.events.contractEventsXdr.flat());
  const price = BigInt(expected.amount);
  const transfer = events.find(
    (e) => e.contractId === expected.asset && e.topics[0] === "transfer" && e.topics[2] === expected.payTo && (amountOf(e.data) ?? 0n) >= price,
  );
  if (!transfer) throw new Error("no matching token transfer to the merchant");
  const wallet = String(transfer.topics[1]);
  const paid = events.find((e) => e.contractId === wallet && e.topics[0] === "paid" && e.topics[1] === expected.payTo);
  if (!paid) throw new Error("transfer did not come from a RUA wallet payment");
  return { hash, wallet, amount: amountOf(transfer.data)!, ledger: tx.ledger };
}
