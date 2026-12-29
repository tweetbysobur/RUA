/** Longest task the AI shopper takes, in characters. */
export const MAX_TASK = 300;

/** Public terms of the web shop. Browser-safe: the dashboard shows them and puts the address in the rules. */
export const WEB_SHOP = {
  payTo: "GDEOMT4TCHJLQE3DCQTZKQSE3JX62XQY4MJTWDLGLR36JCFU5K6A3VKV",
  /** Testnet XLM. */
  asset: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  walletWasmHashes: ["0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb"],
  verifiers: ["CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO"],
  items: [
    { path: "/network", name: "Network snapshot", about: "Latest ledger number and protocol version", price: 1_000_000n },
    { path: "/fees", name: "Fee prices", about: "What a Soroban transaction pays to get into a ledger", price: 2_000_000n },
    { path: "/report", name: "Full report", about: "Ledger, protocol, all fee prices and the ledger range RPC keeps", price: 60_000_000n },
  ],
};
