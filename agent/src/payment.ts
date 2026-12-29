/**
 * x402 v2 messages for RUA payments.
 *
 * RUA uses its own scheme, "rua-zk": the client pays by calling pay() on its
 * RUA wallet (which checks a ZK proof of the owner's policy) and hands the
 * merchant the transaction. Headers and message shapes follow x402 v2:
 * PAYMENT-REQUIRED on the 402, PAYMENT-SIGNATURE on the retry and
 * PAYMENT-RESPONSE on success, each base64-encoded JSON.
 *
 * A transaction hash is public, so it cannot prove who paid. Each 402 carries
 * a one-time challenge. The agent picks a secret, pays with reference =
 * sha256(challenge + secret), and reveals the secret only to the merchant.
 * Someone who copies the hash from the ledger does not know the secret.
 *
 * Browser-safe, so the dashboard's own agent speaks the same messages.
 */
import { StrKey, hash } from "@stellar/stellar-sdk";

import { NETWORK, TESTNET_PASSPHRASE, toHex } from "./constants.js";

export { NETWORK, TESTNET_PASSPHRASE };
export const X402_VERSION = 2;
export const SCHEME = "rua-zk";

export const HEADER_REQUIRED = "payment-required";
export const HEADER_SIGNATURE = "payment-signature";
export const HEADER_RESPONSE = "payment-response";

export interface ResourceInfo {
  url: string;
  description?: string;
  mimeType?: string;
}

/** RUA fields inside x402's `extra`. */
export interface RuaExtra {
  /** 32 random bytes from the merchant, hex. One use only. */
  challenge: string;
  /** Unix seconds after which the merchant no longer accepts this challenge. */
  challengeExpiresAt: number;
  /** Path of the resource the challenge is for. */
  resource: string;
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
  extra: RuaExtra;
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
  payload: {
    transaction: string;
    /** The challenge this payment answers, hex. */
    challenge: string;
    /** The agent's secret behind the on-chain reference, hex. */
    secret: string;
  };
}

export interface SettleResponse {
  success: boolean;
  errorReason?: string;
  payer?: string;
  transaction: string;
  network: string;
  extra?: Record<string, unknown>;
}

const HEX32 = /^[0-9a-f]{64}$/;

export function encodeHeader(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
}

export function decodeHeader<T>(value: string): T {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error("header is not base64");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)))) as T;
}

/** reference = sha256(challenge bytes + secret bytes), both 32 bytes. Hex. */
export function paymentReferenceHex(challengeHex: string, secretHex: string): string {
  if (!HEX32.test(challengeHex) || !HEX32.test(secretHex)) throw new Error("challenge and secret must be 32 bytes of hex");
  const bytes = Uint8Array.from((challengeHex + secretHex).match(/../g)!, (h) => parseInt(h, 16));
  return toHex(hash(bytes as Buffer));
}

/** The same reference as a Buffer, for the Node side. */
export const paymentReference = (challengeHex: string, secretHex: string): Buffer => Buffer.from(paymentReferenceHex(challengeHex, secretHex), "hex");

export function isHex32(v: unknown): v is string {
  return typeof v === "string" && HEX32.test(v);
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
  if (typeof r.amount !== "string" || !/^[1-9][0-9]{0,19}$/.test(r.amount) || BigInt(r.amount) > 2n ** 64n - 1n) {
    throw new Error("amount must be a positive integer below 2^64");
  }
  if (typeof r.maxTimeoutSeconds !== "number" || r.maxTimeoutSeconds <= 0) throw new Error("maxTimeoutSeconds is missing");
  const extra = r.extra as Partial<RuaExtra> | undefined;
  if (!extra || !isHex32(extra.challenge)) throw new Error("payment request has no RUA challenge");
  if (typeof extra.challengeExpiresAt !== "number") throw new Error("challenge has no expiry");
  if (typeof extra.resource !== "string" || !extra.resource.startsWith("/")) throw new Error("challenge names no resource");
  return { ...r, extra: { challenge: extra.challenge, challengeExpiresAt: extra.challengeExpiresAt, resource: extra.resource } } as PaymentRequirements;
}

/** Pick the RUA entry, in the given asset, out of a 402's PaymentRequired. */
export function selectRequirements(required: PaymentRequired, asset: string): PaymentRequirements {
  if (required.x402Version !== X402_VERSION) throw new Error(`x402 version ${required.x402Version} is not supported`);
  const entry = required.accepts?.find((a) => a.scheme === SCHEME && a.network === NETWORK && a.asset === asset);
  if (!entry) throw new Error("merchant does not accept a RUA payment in this wallet's token");
  return checkRequirements(entry);
}

/** The terms a payment must match exactly, challenge included. */
export function sameTerms(a: PaymentRequirements, b: PaymentRequirements): boolean {
  return (
    a.scheme === b.scheme &&
    a.network === b.network &&
    a.asset === b.asset &&
    a.payTo === b.payTo &&
    a.amount === b.amount &&
    a.extra?.challenge === b.extra?.challenge &&
    a.extra?.resource === b.extra?.resource
  );
}
