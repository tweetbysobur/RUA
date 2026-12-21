/**
 * What the merchant and receipt checks read from the ledger, behind a small
 * interface so tests can replay recorded ledger data. The RPC version below
 * is the only one used outside tests. Browser-safe, so the dashboard uses it too.
 */
import { humanizeEvents, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { toHex } from "./constants.js";

export interface LedgerEvent {
  contractId?: string;
  topics: unknown[];
  data: unknown;
}

export interface LedgerTx {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger?: number;
  /** Close time of the transaction's ledger, unix seconds. */
  closeTime?: number;
  events: LedgerEvent[];
}

export interface WalletCode {
  /** sha256 of the contract's wasm, hex. */
  wasmHash: string;
  /** Verifier contract the wallet calls. */
  verifier: string;
}

export interface LedgerView {
  /** Network passphrase of the ledger being read. */
  passphrase(): Promise<string>;
  transaction(hash: string): Promise<LedgerTx>;
  /** Code and verifier of a deployed wallet, or null if it is not a contract instance. */
  walletCode(contractId: string): Promise<WalletCode | null>;
}

export class RpcLedger implements LedgerView {
  constructor(private readonly server: rpc.Server) {}

  async passphrase(): Promise<string> {
    return (await this.server.getNetwork()).passphrase;
  }

  async transaction(hash: string): Promise<LedgerTx> {
    const tx = await this.server.getTransaction(hash);
    if (tx.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return { status: "NOT_FOUND", events: [] };
    const events = humanizeEvents(tx.events.contractEventsXdr.flat()).map((e) => ({
      contractId: e.contractId,
      topics: e.topics,
      data: e.data,
    }));
    return {
      status: tx.status === rpc.Api.GetTransactionStatus.SUCCESS ? "SUCCESS" : "FAILED",
      ledger: tx.ledger,
      closeTime: tx.createdAt,
      events,
    };
  }

  async walletCode(contractId: string): Promise<WalletCode | null> {
    let entry;
    try {
      entry = await this.server.getContractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance(), rpc.Durability.Persistent);
    } catch {
      return null;
    }
    if (entry.val.type !== "contractData") return null;
    const value = entry.val.contractData.val;
    if (value.type !== "scvContractInstance") return null;
    const { executable, storage } = value.instance;
    if (executable.type !== "contractExecutableWasm") return null;
    let verifier = "";
    for (const item of storage ?? []) {
      const key = scValToNative(item.key);
      if (Array.isArray(key) && key[0] === "Verifier") verifier = String(scValToNative(item.val));
    }
    return { wasmHash: toHex(executable.wasmHash.value), verifier };
  }
}

/** Token amount from a SAC transfer event's data (plain i128, or a map with amount). */
export function transferAmount(data: unknown): bigint | null {
  if (typeof data === "bigint") return data;
  if (data && typeof data === "object" && "amount" in data) {
    const a = (data as { amount: unknown }).amount;
    return typeof a === "bigint" ? a : null;
  }
  return null;
}

/** Bytes from a decoded event field, as hex. */
export function hexOf(v: unknown): string | null {
  if (v instanceof Uint8Array) return toHex(v);
  return null;
}
