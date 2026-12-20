import { Keypair, contract } from "@stellar/stellar-sdk";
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
  pay(args: { merchant: string; amount: bigint; proof: { a: Buffer; b: Buffer; c: Buffer } }): Promise<Tx<null>>;
}

/** Thin client for a deployed RUA wallet. */
export class RuaWallet {
  private constructor(private readonly client: contract.Client & WalletMethods) {}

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
    return new RuaWallet(client);
  }

  /** Read-only access, for the policy prover. */
  static async readOnly(walletId: string): Promise<RuaWallet> {
    const { rpcUrl, networkPassphrase } = network();
    return new RuaWallet(await contract.Client.from<WalletMethods>({ contractId: walletId, rpcUrl, networkPassphrase }));
  }

  async status(): Promise<WalletStatus> {
    return (await this.client.status()).result;
  }

  /** Submit `pay` and wait for the ledger. Returns the transaction hash. */
  async pay(merchant: string, amount: bigint, p: SpendProof): Promise<string> {
    const tx = await this.client.pay({
      merchant,
      amount,
      proof: { a: Buffer.from(p.proof.a, "hex"), b: Buffer.from(p.proof.b, "hex"), c: Buffer.from(p.proof.c, "hex") },
    });
    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash;
    if (!hash || sent.getTransactionResponse?.status !== "SUCCESS") {
      throw new Error(`payment did not confirm${hash ? ` (tx ${hash})` : ""}`);
    }
    return hash;
  }
}
