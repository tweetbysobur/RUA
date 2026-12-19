import { Keypair, contract } from "@stellar/stellar-sdk";
import { network } from "./config.js";
import type { SpendProof } from "./prover.js";

interface WalletStatus {
  owner: string;
  agent: string;
  token: string;
  verifier: string;
  commitment: Buffer;
  paused: boolean;
  day: bigint;
  spent_today: bigint;
  balance: bigint;
}

type Tx<T> = contract.AssembledTransaction<T>;

interface WalletMethods {
  spent_today(): Promise<Tx<bigint>>;
  status(): Promise<Tx<WalletStatus>>;
  pay(args: { merchant: string; amount: bigint; proof: { a: Buffer; b: Buffer; c: Buffer } }): Promise<Tx<null>>;
}

/** Thin client for a deployed RUA wallet, signing as the agent. */
export class RuaWallet {
  private constructor(private readonly client: contract.Client & WalletMethods) {}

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

  async status(): Promise<WalletStatus> {
    return (await this.client.status()).result;
  }

  async spentToday(): Promise<bigint> {
    return BigInt((await this.client.spent_today()).result);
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
