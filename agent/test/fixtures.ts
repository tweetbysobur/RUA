/**
 * Recorded-ledger stand-ins for merchant and receipt tests. The shapes match
 * what RpcLedger returns from Stellar RPC (humanized events). Proof checking
 * is not involved here: it is covered by the contract tests with real proofs.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { ChallengeStore } from "../src/challenge-store.js";
import type { LedgerEvent, LedgerTx, LedgerView, WalletCode } from "../src/ledger.js";
import { NETWORK, TESTNET_PASSPHRASE, paymentReference } from "../src/payment.js";
import type { Trust } from "../src/receipt.js";

export const contractId = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
export const WALLET = contractId(1);
export const ASSET = contractId(2);
export const VERIFIER = contractId(3);
export const FAKE_WALLET = contractId(4);
export const OTHER_VERIFIER = contractId(5);
export const MERCHANT = Keypair.random().publicKey();
export const WALLET_WASM = createHash("sha256").update("rua wallet wasm").digest("hex");
export const FAKE_WASM = createHash("sha256").update("look-alike wasm").digest("hex");
export const COMMITMENT = Buffer.alloc(32, 9);

export const trust: Trust = { walletWasmHashes: [WALLET_WASM], verifiers: [VERIFIER], passphrase: TESTNET_PASSPHRASE };

export function newStore(): { store: ChallengeStore; file: string } {
  const file = join(mkdtempSync(join(tmpdir(), "rua-test-")), "merchant.json");
  return { store: new ChallengeStore(file), file };
}

export function paidTx(args: { wallet?: string; amount: bigint; reference: Buffer; closeTime: number; transferAmount?: bigint }): LedgerTx {
  const wallet = args.wallet ?? WALLET;
  const events: LedgerEvent[] = [
    { contractId: ASSET, topics: ["transfer", wallet, MERCHANT, "native"], data: args.transferAmount ?? args.amount },
    {
      contractId: wallet,
      topics: ["paid", MERCHANT],
      data: { amount: args.amount, spent_today: args.amount, day: 20_000n, nonce: 0n, reference: args.reference, commitment: COMMITMENT },
    },
  ];
  return { status: "SUCCESS", ledger: 1234, closeTime: args.closeTime, events };
}

export class FakeLedger implements LedgerView {
  txs = new Map<string, LedgerTx>();
  code = new Map<string, WalletCode>([
    [WALLET, { wasmHash: WALLET_WASM, verifier: VERIFIER }],
    [FAKE_WALLET, { wasmHash: FAKE_WASM, verifier: VERIFIER }],
  ]);
  constructor(private readonly net = TESTNET_PASSPHRASE) {}
  async passphrase() {
    return this.net;
  }
  async transaction(hash: string): Promise<LedgerTx> {
    return this.txs.get(hash) ?? { status: "NOT_FOUND", events: [] };
  }
  async walletCode(id: string) {
    return this.code.get(id) ?? null;
  }
}

export const hex32 = () => randomBytes(32).toString("hex");

/** Issue a challenge, pay it on the fake ledger, return what the payer knows. */
export function payChallenge(store: ChallengeStore, ledger: FakeLedger, now: number, opts: { wallet?: string; amount?: bigint } = {}) {
  const record = store.issue({ resource: "/network", amount: "1000000", asset: ASSET, payTo: MERCHANT, network: NETWORK }, now);
  const secret = hex32();
  const reference = paymentReference(record.challenge, secret);
  const tx = hex32();
  ledger.txs.set(tx, paidTx({ wallet: opts.wallet ?? WALLET, amount: opts.amount ?? 1_000_000n, reference, closeTime: now + 5 }));
  const accepted = {
    scheme: "rua-zk",
    network: NETWORK,
    asset: ASSET,
    amount: record.amount,
    payTo: MERCHANT,
    maxTimeoutSeconds: 600,
    extra: { challenge: record.challenge, challengeExpiresAt: record.expiresAt, resource: "/network" },
  };
  return { record, secret, reference, tx, accepted };
}
