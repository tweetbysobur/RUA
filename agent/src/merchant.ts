/**
 * Demo merchant: a paid API that answers x402 402s until it sees a confirmed
 * RUA payment. The data it sells is a live snapshot of Stellar testnet read from
 * RPC, so what the agent buys is real.
 *
 * Every 402 carries a one-time challenge. The merchant serves only a
 * presenter who knows the secret behind the payment's on-chain reference, so
 * copying a transaction hash from the ledger buys nothing.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { rpc } from "@stellar/stellar-sdk";
import { ChallengeStore } from "./challenge-store.js";
import { env, fromRoot, network } from "./config.js";
import { RpcLedger } from "./ledger.js";
import {
  HEADER_REQUIRED,
  HEADER_RESPONSE,
  HEADER_SIGNATURE,
  NETWORK,
  SCHEME,
  TESTNET_PASSPHRASE,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
  type SettleResponse,
  decodeHeader,
  encodeHeader,
} from "./payment.js";
import type { Trust } from "./receipt.js";
import { redeem } from "./redeem.js";

const { rpcUrl, networkPassphrase } = network();
if (networkPassphrase !== TESTNET_PASSPHRASE) throw new Error("this demo merchant runs on Stellar testnet only");
const server = new rpc.Server(rpcUrl);
const view = new RpcLedger(server);
const payTo = env("MERCHANT_PUBLIC");
const asset = env("TOKEN_ID");
const port = Number(process.env.MERCHANT_PORT ?? 4021);
const store = new ChallengeStore(fromRoot(`.rua/merchant-${port}.json`));
const list = (name: string) => env(name).split(",").map((s) => s.trim()).filter(Boolean);
const trust: Trust = {
  walletWasmHashes: list("TRUSTED_WALLET_WASM_HASHES"),
  verifiers: list("TRUSTED_VERIFIERS"),
  passphrase: TESTNET_PASSPHRASE,
};

interface Product {
  price: bigint;
  description: string;
  serve(): Promise<unknown>;
}

const products: Record<string, Product> = {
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
};

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

const units = (stroops: bigint) => (Number(stroops) / 10_000_000).toString();
const currency = process.env.TOKEN_SYMBOL ?? "XLM";

/** The free price list: what is for sale, where and for how much. */
const catalog = () => Object.entries(products).map(([path, p]) => ({ url: `http://localhost:${port}${path}`, description: p.description, price: units(p.price), currency }));

/** A fresh challenge and the 402 that carries it. */
function paymentRequired(res: ServerResponse, path: string, product: Product, error?: string) {
  const now = Math.floor(Date.now() / 1000);
  const record = store.issue({ resource: path, amount: product.price.toString(), asset, payTo, network: NETWORK }, now);
  const required: PaymentRequired = {
    x402Version: X402_VERSION,
    ...(error ? { error } : {}),
    resource: { url: `http://localhost:${port}${path}`, description: product.description, mimeType: "application/json" },
    accepts: [
      {
        scheme: SCHEME,
        network: NETWORK,
        asset,
        amount: record.amount,
        payTo,
        maxTimeoutSeconds: record.expiresAt - now,
        extra: { challenge: record.challenge, challengeExpiresAt: record.expiresAt, resource: path },
      },
    ],
  };
  send(res, 402, required, { [HEADER_REQUIRED]: encodeHeader(required) });
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/health") return send(res, 200, { ok: true, payTo });
  if (path === "/catalog") return send(res, 200, catalog());
  const product = products[path];
  if (!product) return send(res, 404, { error: "not found", products: Object.keys(products) });

  const header = req.headers[HEADER_SIGNATURE];
  if (typeof header !== "string") return paymentRequired(res, path, product);

  let payment: PaymentPayload;
  try {
    payment = decodeHeader<PaymentPayload>(header);
  } catch {
    return paymentRequired(res, path, product, "payment header is not valid x402");
  }
  const result = await redeem({ store, view, trust, payment, resource: path, now: Math.floor(Date.now() / 1000) });
  if (!result.ok) {
    console.log(`refused redemption for ${path}: ${result.reason}`);
    return paymentRequired(res, path, product, result.reason);
  }
  const r = result.receipt;
  console.log(`${result.again ? "served again" : "paid"} ${r.amount} by wallet ${r.wallet} in ledger ${r.ledger}, serving ${path}`);
  const settlement: SettleResponse = { success: true, transaction: r.tx, network: NETWORK, payer: r.wallet, extra: { receipt: r } };
  send(res, 200, { data: await product.serve(), receipt: r }, { [HEADER_RESPONSE]: encodeHeader(settlement) });
}

createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(`merchant error: ${(err as Error).message}`);
    send(res, 500, { error: "merchant error" });
  });
}).listen(port, () => {
  console.log(`merchant ${payTo} listening on http://localhost:${port}`);
  for (const [path, p] of Object.entries(products)) console.log(`  ${path}  ${p.price} stroops  ${p.description}`);
});
