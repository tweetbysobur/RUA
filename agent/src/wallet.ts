import { Keypair, contract, rpc } from "@stellar/stellar-sdk";
import { network } from "./config.js";
import type { SpendProof } from "./proof.js";

export interface WalletStatus {
  owner: string;
  agent: string;
  token: string;
  verifier: string;
  commitment: Buffer;
  paused: boolean;
  day: bigint;
  spent_today: bigint;
  nonce: bigint;
  balance: bigint;
}

type Tx<T> = contract.AssembledTransaction<T>;

interface WalletMethods {
  status(): Promise<Tx<WalletStatus>>;
  reference_used(args: { reference: Buffer }): Promise<Tx<boolean>>;
  pay(args: { merchant: string; amount: bigint; reference: Buffer; proof: { a: Buffer; b: Buffer; c: Buffer } }): Promise<Tx<null>>;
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
  ) {}

  /** Signs as the agent. Needed for `pay`. */
  static async connect(walletId: string, agent: Keypair): Promise<RuaWallet> {
    const { rpcUrl, networkPassphrase } = network();
    const client = await contract.Client.from<WalletMethods>({
      contractId: walletId,
      rpcUrl,
      networkPassphrase,
      publicKey: agent.publicKey(),
      ...contract.basicNodeSigner(agent, networkPassphrase),
    });
    return new RuaWallet(client, new rpc.Server(rpcUrl));
  }

  /** Read-only access, for the policy prover. */
  static async readOnly(walletId: string): Promise<RuaWallet> {
    const { rpcUrl, networkPassphrase } = network();
    return new RuaWallet(await contract.Client.from<WalletMethods>({ contractId: walletId, rpcUrl, networkPassphrase }), new rpc.Server(rpcUrl));
  }

  async status(): Promise<WalletStatus> {
    return (await this.client.status()).result;
  }

  async referenceUsed(reference: Buffer): Promise<boolean> {
    return (await this.client.reference_used({ reference })).result;
  }

  /**
   * Submit `pay` and wait for the ledger. Returns the transaction hash.
   * Throws PaymentPending if the transaction was sent but did not confirm in
   * time: the caller must not pay again before finding out what happened.
   */
  async pay(merchant: string, amount: bigint, reference: Buffer, p: SpendProof, waitSeconds = 60): Promise<string> {
    const tx = await this.client.pay({
      merchant,
      amount,
      reference,
      proof: { a: Buffer.from(p.proof.a, "hex"), b: Buffer.from(p.proof.b, "hex"), c: Buffer.from(p.proof.c, "hex") },
    });
    await tx.sign();
    if (!tx.signed) throw new Error("payment was not signed");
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
