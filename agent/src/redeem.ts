/**
 * The merchant's decision on a PAYMENT-SIGNATURE: serve or not. Kept apart
 * from the HTTP server so every rule can be tested against recorded ledger
 * data.
 */
import { type ChallengeRecord, type ChallengeStore, sha256Hex } from "./challenge-store.js";
import type { LedgerView } from "./ledger.js";
import { type PaymentPayload, X402_VERSION, isHex32, paymentReference, sameTerms } from "./payment.js";
import { type Receipt, type Trust, buildReceipt, findPaid, findTransfer } from "./receipt.js";

/** Extra seconds after a challenge expires for its payment's ledger to close. */
const CLOSE_GRACE = 60;

export type Redemption = { ok: true; receipt: Receipt; again: boolean } | { ok: false; reason: string };

function termsOf(r: ChallengeRecord) {
  return {
    scheme: "rua-zk",
    network: r.network,
    asset: r.asset,
    amount: r.amount,
    payTo: r.payTo,
    extra: { challenge: r.challenge, resource: r.resource, challengeExpiresAt: r.expiresAt },
  };
}

export async function redeem(args: {
  store: Pick<ChallengeStore, "get" | "markRedeemed">;
  view: LedgerView;
  trust: Trust;
  payment: PaymentPayload;
  resource: string;
  now: number;
}): Promise<Redemption> {
  const { store, view, trust, payment, resource, now } = args;
  const fail = (reason: string): Redemption => ({ ok: false, reason });

  if (payment?.x402Version !== X402_VERSION || !payment.accepted || !payment.payload) return fail("payment header is not valid x402");
  const { transaction: tx, challenge, secret } = payment.payload;
  if (!isHex32(challenge) || !isHex32(secret) || !/^[0-9a-f]{64}$/.test(tx ?? "")) return fail("payment is missing its transaction, challenge or secret");

  const record = store.get(challenge);
  if (!record || record.resource !== resource) return fail("unknown challenge for this resource");
  const terms = termsOf(record);
  if (!sameTerms(payment.accepted, { ...terms, maxTimeoutSeconds: 0 })) return fail("payment does not match these terms");

  if (record.status === "redeemed") {
    // The payer may fetch again with the same secret. Nobody else can.
    if (record.tx === tx && record.secretHash === sha256Hex(secret)) {
      return { ok: true, receipt: await buildReceipt(view, { tx, merchant: record.payTo, asset: record.asset, reference: paymentReference(challenge, secret).toString("hex") }), again: true };
    }
    return fail("payment already used");
  }
  if (now > record.expiresAt + CLOSE_GRACE) return fail("challenge has expired");

  if ((await view.passphrase()) !== trust.passphrase) return fail("merchant is reading the wrong network");
  const ledgerTx = await view.transaction(tx);
  if (ledgerTx.status !== "SUCCESS") return fail(`transaction is ${ledgerTx.status.toLowerCase()}`);
  if ((ledgerTx.closeTime ?? Infinity) > record.expiresAt) return fail("payment landed after the challenge expired");

  const reference = paymentReference(challenge, secret).toString("hex");
  const paid = findPaid(ledgerTx, record.payTo, reference);
  if (!paid?.event.contractId) return fail("no payment with this challenge and secret in the transaction");
  const wallet = paid.event.contractId;
  if (paid.amount !== BigInt(record.amount)) return fail("paid amount differs from the price");

  const code = await view.walletCode(wallet);
  if (!code || !trust.walletWasmHashes.includes(code.wasmHash)) return fail("payer is not a trusted RUA wallet");
  if (!trust.verifiers.includes(code.verifier)) return fail("wallet uses an untrusted verifier");
  if (!findTransfer(ledgerTx, record.asset, wallet, record.payTo, BigInt(record.amount))) return fail("no matching token transfer to the merchant");

  // Persist before serving, so a crash cannot let the payment be used twice.
  store.markRedeemed(challenge, tx, wallet, secret, now);
  return { ok: true, receipt: await buildReceipt(view, { tx, merchant: record.payTo, asset: record.asset, reference }), again: false };
}
