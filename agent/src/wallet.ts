import { Keypair, contract, rpc } from "@stellar/stellar-sdk";
import { network } from "./config.js";
import type { SpendProof } from "./proof.js";

export interface WalletStatus {
  owner: string;
  pending_owner?: string;
  recovery?: string;
  recovery_delay: bigint;
  recovery_new_owner?: string;
  recovery_eta: bigint;
  token: string;
  verifier: string;
  paused: boolean;
  /** Mandates created so far. Ids run from 1 to this. */
  mandates: number;
  balance: bigint;
}

/** Contract enum MandateStatus: 0 Active, 1 Paused, 2 Revoked, 3 Completed. */
export const MANDATE_STATUS = ["Active", "Paused", "Revoked", "Completed"] as const;

export interface Mandate {
  agent: string;
  commitment: Buffer;
  valid_from: bigint;
  valid_until: bigint;
  status: number;
  spent: bigint;
  nonce: bigint;
}

type Tx<T> = contract.AssembledTransaction<T>;

interface WalletMethods {
  status(): Promise<Tx<WalletStatus>>;
  mandate(args: { id: number }): Promise<Tx<contract.Result<Mandate>>>;
  reference_used(args: { reference: Buffer }): Promise<Tx<boolean>>;
  pay(args: {
    mandate_id: number;
    merchant: string;
    amount: bigint;
    reference: Buffer;
    proof: { a: Buffer; b: Buffer; c: Buffer };
  }): Promise<Tx<contract.Result<void>>>;
}

/** Highest network fee an agent pays for one payment unless set otherwise: 1 XLM. */
export const DEFAULT_MAX_FEE = 10_000_000n;

/** The network fee for a payment is above the agent's cap, or unknown, so it is not sent. */
export class FeeTooHigh extends Error {}

/**
 * Fails closed when a payment's total network fee (inclusion fee plus resource
 * fee, storage rent included) is above the cap, or is not a positive number.
 */
export function checkFee(fee: string | bigint | undefined, cap: bigint): void {
  const value = typeof fee === "bigint" ? fee : /^[0-9]+$/.test(fee ?? "") ? BigInt(fee as string) : 0n;
  if (value <= 0n) throw new FeeTooHigh("network fee is unknown, so it cannot be checked against this agent's cap");
  if (value > cap) throw new FeeTooHigh(`network fee of ${value} stroops is above this agent's cap of ${cap} stroops`);
}

/**
 * The fee cap from AGENT_MAX_FEE, in stroops. Unset or blank means the default.
 * Anything else that is not a positive whole number stops the agent: a typo
 * must not change how much it is willing to pay.
 */
export function parseMaxFee(value: string | undefined): bigint {
  const text = value?.trim();
  if (!text) return DEFAULT_MAX_FEE;
  if (!/^[1-9][0-9]*$/.test(text)) throw new Error("AGENT_MAX_FEE must be a positive whole number of stroops");
  return BigInt(text);
}

/** The transaction went out but its result is not known yet. */
export class PaymentPending extends Error {
  constructor(readonly hash: string) {
    super(`payment sent but not confirmed yet (tx ${hash})`);
  }
}

/** Thin client for a deployed RUA wallet. */
export class RuaWallet {
  private constructor(
    private readonly client: contract.Client & WalletMethods,
    private readonly server: rpc.Server,
    private readonly maxFee: bigint = DEFAULT_MAX_FEE,
  ) {}

  /** Signs as the agent. Needed for `pay`. */
  static async connect(walletId: string, agent: Keypair, maxFee: bigint = DEFAULT_MAX_FEE): Promise<RuaWallet> {
    const { rpcUrl, networkPassphrase } = network();
    const client = await contract.Client.from<WalletMethods>({
      contractId: walletId,
      rpcUrl,
      networkPassphrase,
      publicKey: agent.publicKey(),
      ...contract.basicNodeSigner(agent, networkPassphrase),
    });
    return new RuaWallet(client, new rpc.Server(rpcUrl), maxFee);
  }

  /** Read-only access, for the policy prover and status reads. */
  static async readOnly(walletId: string): Promise<RuaWallet> {
    const { rpcUrl, networkPassphrase } = network();
    return new RuaWallet(await contract.Client.from<WalletMethods>({ contractId: walletId, rpcUrl, networkPassphrase }), new rpc.Server(rpcUrl));
  }

  async status(): Promise<WalletStatus> {
    return (await this.client.status()).result;
  }

  /** A mandate's current state. Throws if there is no such mandate. */
  async mandate(id: number): Promise<Mandate> {
    return (await this.client.mandate({ id })).result.unwrap();
  }

  async referenceUsed(reference: Buffer): Promise<boolean> {
    return (await this.client.reference_used({ reference })).result;
  }

  /**
   * Submit `pay` and wait for the ledger. Returns the transaction hash.
   * Throws PaymentPending if the transaction was sent but did not confirm in
   * time: the caller must not pay again before finding out what happened.
   */
  async pay(mandateId: number, merchant: string, amount: bigint, reference: Buffer, p: SpendProof, waitSeconds = 60): Promise<string> {
    const tx = await this.client.pay({
      mandate_id: mandateId,
      merchant,
      amount,
      reference,
      proof: { a: Buffer.from(p.proof.a, "hex"), b: Buffer.from(p.proof.b, "hex"), c: Buffer.from(p.proof.c, "hex") },
    });
    // The fee includes storage rent, which a contract call can raise. Check it
    // before signing, so a surprise cost is refused rather than paid.
    checkFee(tx.built?.fee, this.maxFee);
    await tx.sign();
    if (!tx.signed) throw new Error("payment was not signed");
    // Signing rebuilds the transaction, so check the fee that will be sent too.
    checkFee(tx.signed.fee, this.maxFee);
    const sent = await this.server.sendTransaction(tx.signed);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error(`payment was not accepted by RPC (${sent.status})`);
    return this.confirm(sent.hash, waitSeconds);
  }

  /** Wait for a sent transaction. Throws PaymentPending when still unknown. */
  async confirm(hash: string, waitSeconds = 60): Promise<string> {
    const until = Date.now() + waitSeconds * 1000;
    while (Date.now() < until) {
      const got = await this.server.getTransaction(hash);
      if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return hash;
      if (got.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`payment failed on chain (tx ${hash})`);
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new PaymentPending(hash);
  }
}
