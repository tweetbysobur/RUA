/** What the demo shops sell: live facts about Stellar testnet, read from RPC when they are served. */
import type { rpc } from "@stellar/stellar-sdk";

export interface Product {
  price: bigint;
  description: string;
  serve(): Promise<unknown>;
}

export const productsFrom = (server: rpc.Server): Record<string, Product> => ({
  "/network": {
    price: 1_000_000n, // 0.1 of the wallet's token
    description: "Live Stellar testnet snapshot: latest ledger and protocol",
    async serve() {
      const latest = await server.getLatestLedger();
      return { ledger: latest.sequence, protocol: latest.protocolVersion, ledgerId: latest.id, readAt: new Date().toISOString() };
    },
  },
  "/fees": {
    price: 2_000_000n, // 0.2
    description: "Live Soroban inclusion fee percentiles",
    async serve() {
      const fees = await server.getFeeStats();
      return { sorobanInclusionFee: fees.sorobanInclusionFee, ledger: fees.latestLedger, readAt: new Date().toISOString() };
    },
  },
  "/report": {
    price: 60_000_000n, // 6, above the demo mandate's per-payment limit
    description: "Full network report: ledger, protocol, fees and the ledger range RPC keeps",
    async serve() {
      const [latest, fees, health] = await Promise.all([server.getLatestLedger(), server.getFeeStats(), server.getHealth()]);
      return {
        ledger: latest.sequence,
        protocol: latest.protocolVersion,
        sorobanInclusionFee: fees.sorobanInclusionFee,
        inclusionFee: fees.inclusionFee,
        oldestLedger: health.oldestLedger,
        readAt: new Date().toISOString(),
      };
    },
  },
});
