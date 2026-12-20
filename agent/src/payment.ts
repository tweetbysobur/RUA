/**
 * x402 v2 messages for RUA payments, and the on-ledger check a merchant runs.
 *
 * RUA uses its own scheme, "rua-zk": the client pays by calling pay() on its
 * RUA wallet (which checks a ZK proof of the owner's policy) and hands the
 * merchant the transaction hash. Headers and message shapes follow x402 v2:
 * PAYMENT-REQUIRED on the 402, PAYMENT-SIGNATURE on the retry and
 * PAYMENT-RESPONSE on success, each base64-encoded JSON.
 */
import { StrKey, humanizeEvents, rpc } from "@stellar/stellar-sdk";

export const X402_VERSION = 2;
export const SCHEME = "rua-zk";
export const NETWORK = "stellar:testnet";

export const HEADER_REQUIRED = "payment-required";
export const HEADER_SIGNATURE = "payment-signature";
export const HEADER_RESPONSE = "payment-response";

export interface ResourceInfo {
  url: string;
  description?: string;
  mimeType?: string;
}

export interface PaymentRequirements {
  scheme: string;
  network: string;
  /** Token contract to pay in. */
  asset: string;
  /** Price in the token's smallest unit. */
  amount: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: Record<string, unknown>;
}

export interface PaymentRequired {
  x402Version: number;
  error?: string;
  resource: ResourceInfo;
  accepts: PaymentRequirements[];
}

export interface PaymentPayload {
  x402Version: number;
  resource?: ResourceInfo;
  accepted: PaymentRequirements;
  payload: { transaction: string };
}

export interface SettleResponse {
  success: boolean;
  errorReason?: string;
  payer?: string;
  transaction: string;
  network: string;
}

export function encodeHeader(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64");
}

export function decodeHeader<T>(value: string): T {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error("header is not base64");
  return JSON.parse(Buffer.from(value, "base64").toString("utf8")) as T;
}

function isAddress(a: unknown): a is string {
  return typeof a === "string" && (StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a));
}

/** Check one requirements entry is a usable RUA payment request. */
export function checkRequirements(r: Partial<PaymentRequirements>): PaymentRequirements {
  if (r.scheme !== SCHEME) throw new Error(`scheme ${r.scheme} is not ${SCHEME}`);
  if (r.network !== NETWORK) throw new Error(`network ${r.network} is not ${NETWORK}`);
  if (!isAddress(r.payTo)) throw new Error("payTo is not a Stellar address");
  if (typeof r.asset !== "string" || !StrKey.isValidContract(r.asset)) throw new Error("asset is not a token contract");
  if (typeof r.amount !== "string" || !/^[1-9][0-9]{0,19}$/.test(r.amount)) throw new Error("amount must be a positive integer");
  if (typeof r.maxTimeoutSeconds !== "number" || r.maxTimeoutSeconds <= 0) throw new Error("maxTimeoutSeconds is missing");
  return { ...r, extra: r.extra ?? {} } as PaymentRequirements;
}

/** Pick the RUA entry, in the given asset, out of a 402's PaymentRequired. */
export function selectRequirements(required: PaymentRequired, asset: string): PaymentRequirements {
  if (required.x402Version !== X402_VERSION) throw new Error(`x402 version ${required.x402Version} is not supported`);
  const entry = required.accepts?.find((a) => a.scheme === SCHEME && a.network === NETWORK && a.asset === asset);
  if (!entry) throw new Error("merchant does not accept a RUA payment in this wallet's token");
  return checkRequirements(entry);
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
 * `expected.maxTimeoutSeconds`. The token's own transfer event is the proof
 * of funds; the wallet's `paid` event shows it went through a RUA policy check.
 */
export async function verifyPayment(
  server: rpc.Server,
  hash: string,
  expected: Pick<PaymentRequirements, "asset" | "payTo" | "amount" | "maxTimeoutSeconds">,
): Promise<VerifiedPayment> {
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw new Error("payment transaction is not a transaction hash");
  const tx = await server.getTransaction(hash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction is ${tx.status.toLowerCase()}`);
  if (tx.latestLedgerCloseTime - tx.createdAt > expected.maxTimeoutSeconds) throw new Error("payment is too old");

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
