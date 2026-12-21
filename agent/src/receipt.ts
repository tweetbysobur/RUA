/**
 * RUA payment receipts. Every field can be re-checked against the ledger by
 * anyone, and none of them reveals the private policy (merchant list, caps).
 * Browser-safe, so the dashboard checks receipts with the same code.
 */
import { hash } from "@stellar/stellar-sdk";
import { NETWORK, toHex } from "./constants.js";
import { type LedgerEvent, type LedgerTx, type LedgerView, hexOf, transferAmount } from "./ledger.js";

export interface Receipt {
  version: 1;
  network: string;
  /** sha256 of the network passphrase, hex. */
  networkId: string;
  tx: string;
  ledger: number;
  ledgerCloseTime: number;
  wallet: string;
  walletWasmHash: string;
  verifier: string;
  mandateId: number;
  commitment: string;
  merchant: string;
  asset: string;
  amount: string;
  reference: string;
  /** Payment number within the mandate. */
  nonce: string;
  /** Mandate total after this payment. */
  spentAfter: string;
}

/** Which wallets and verifiers a checker accepts as genuine RUA. */
export interface Trust {
  walletWasmHashes: string[];
  verifiers: string[];
  passphrase: string;
}

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

export function networkId(passphrase: string): string {
  return toHex(hash(new TextEncoder().encode(passphrase) as Buffer));
}

interface PaidFields {
  event: LedgerEvent;
  mandateId: number;
  amount: bigint;
  reference: string;
  commitment: string;
  nonce: bigint;
  spent: bigint;
}

function paidFields(e: LedgerEvent): PaidFields | null {
  if (e.topics[0] !== "paid" || typeof e.data !== "object" || e.data === null) return null;
  const d = e.data as Record<string, unknown>;
  const reference = hexOf(d.reference);
  const commitment = hexOf(d.commitment);
  if (typeof d.amount !== "bigint" || !reference || !commitment) return null;
  return {
    event: e,
    mandateId: Number(e.topics[2]),
    amount: d.amount,
    reference,
    commitment,
    nonce: BigInt(d.nonce as bigint),
    spent: BigInt(d.spent as bigint),
  };
}

/** The `paid` event in a transaction that pays `merchant` with `reference`, if any. */
export function findPaid(tx: LedgerTx, merchant: string, reference: string): PaidFields | null {
  for (const e of tx.events) {
    const p = paidFields(e);
    if (p && e.topics[1] === merchant && p.reference === reference) return p;
  }
  return null;
}

/** The token transfer from `wallet` to `merchant` of exactly `amount` of `asset`. */
export function findTransfer(tx: LedgerTx, asset: string, wallet: string, merchant: string, amount: bigint): LedgerEvent | null {
  return (
    tx.events.find(
      (e) => e.contractId === asset && e.topics[0] === "transfer" && e.topics[1] === wallet && e.topics[2] === merchant && transferAmount(e.data) === amount,
    ) ?? null
  );
}

/**
 * Build a receipt for a payment the caller already checked, from the
 * transaction and the wallet's code.
 */
export async function buildReceipt(
  view: LedgerView,
  args: { tx: string; merchant: string; asset: string; reference: string },
): Promise<Receipt> {
  const tx = await view.transaction(args.tx);
  if (tx.status !== "SUCCESS") throw new Error(`transaction is ${tx.status.toLowerCase()}`);
  const paid = findPaid(tx, args.merchant, args.reference);
  if (!paid?.event.contractId) throw new Error("no RUA payment with this reference in the transaction");
  const wallet = paid.event.contractId;
  const code = await view.walletCode(wallet);
  if (!code) throw new Error("payer is not a contract");
  const passphrase = await view.passphrase();
  return {
    version: 1,
    network: NETWORK,
    networkId: networkId(passphrase),
    tx: args.tx,
    ledger: tx.ledger ?? 0,
    ledgerCloseTime: tx.closeTime ?? 0,
    wallet,
    walletWasmHash: code.wasmHash,
    verifier: code.verifier,
    mandateId: paid.mandateId,
    commitment: paid.commitment,
    merchant: args.merchant,
    asset: args.asset,
    amount: paid.amount.toString(),
    reference: paid.reference,
    nonce: paid.nonce.toString(),
    spentAfter: paid.spent.toString(),
  };
}

/**
 * Re-check every receipt field against the ledger. The receipt is verified
 * only if every check passes.
 */
export async function verifyReceipt(receipt: Receipt, view: LedgerView, trust: Trust): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, ...(detail ? { detail } : {}) });

  const passphrase = await view.passphrase();
  add("network", passphrase === trust.passphrase && receipt.networkId === networkId(passphrase) && receipt.network === NETWORK);

  const tx = await view.transaction(receipt.tx);
  add("transaction succeeded", tx.status === "SUCCESS", tx.status);
  add("ledger", tx.ledger === receipt.ledger && tx.closeTime === receipt.ledgerCloseTime);

  const paid = findPaid(tx, receipt.merchant, receipt.reference);
  const fromWallet = paid?.event.contractId === receipt.wallet;
  add("paid event from the wallet", Boolean(paid) && fromWallet);
  add(
    "paid event fields",
    Boolean(paid) &&
      paid!.amount.toString() === receipt.amount &&
      paid!.commitment === receipt.commitment &&
      paid!.mandateId === receipt.mandateId &&
      paid!.nonce.toString() === receipt.nonce &&
      paid!.spent.toString() === receipt.spentAfter,
  );
  add("token transfer", findTransfer(tx, receipt.asset, receipt.wallet, receipt.merchant, BigInt(receipt.amount)) !== null);

  const code = await view.walletCode(receipt.wallet);
  add("wallet code is RUA", Boolean(code) && code!.wasmHash === receipt.walletWasmHash && trust.walletWasmHashes.includes(code!.wasmHash));
  add("verifier is trusted", Boolean(code) && code!.verifier === receipt.verifier && trust.verifiers.includes(code!.verifier));
  return checks;
}

export const verified = (checks: Check[]) => checks.length > 0 && checks.every((c) => c.ok);
