/**
 * Demo merchant: a paid API that answers 402 until it sees a confirmed RUA
 * payment. The data it sells is a live snapshot of Stellar testnet read from
 * RPC, so what the agent buys is real.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { rpc } from "@stellar/stellar-sdk";
import { env, network } from "./config.js";
import { PAYMENT_HEADER, type PaymentRequired, verifyPayment } from "./payment.js";

const { rpcUrl } = network();
const server = new rpc.Server(rpcUrl);
const payTo = env("MERCHANT_PUBLIC");
const asset = env("TOKEN_ID");
const port = Number(process.env.MERCHANT_PORT ?? 4021);

interface Product {
  price: bigint;
  description: string;
  serve(): Promise<unknown>;
}

const products: Record<string, Product> = {
  "/network": {
    price: 1_000_000n, // 0.1 XLM
    description: "Live Stellar testnet snapshot: latest ledger and protocol",
    async serve() {
      const latest = await server.getLatestLedger();
      return { ledger: latest.sequence, protocol: latest.protocolVersion, ledgerId: latest.id, readAt: new Date().toISOString() };
    },
  },
  "/fees": {
    price: 2_000_000n, // 0.2 XLM
    description: "Live Soroban inclusion fee percentiles",
    async serve() {
      const fees = await server.getFeeStats();
      return { sorobanInclusionFee: fees.sorobanInclusionFee, ledger: fees.latestLedger, readAt: new Date().toISOString() };
    },
  },
  "/report": {
    price: 60_000_000n, // 6 XLM, above the demo policy's per-payment cap
    description: "Premium report priced above the demo policy cap",
    async serve() {
      return { note: "This endpoint exists to show the policy refusing a payment." };
    },
  },
};

/** Transaction hashes already redeemed, so one payment buys one response. */
const redeemed = new Set<string>();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const product = products[path];
  if (!product) return send(res, 404, { error: "not found", products: Object.keys(products) });

  const requirement: PaymentRequired = {
    scheme: "rua-zk",
    network: "stellar:testnet",
    asset,
    payTo,
    amount: product.price.toString(),
    resource: path,
    description: product.description,
  };
  const hash = req.headers[PAYMENT_HEADER];
  if (typeof hash !== "string") return send(res, 402, requirement);
  if (redeemed.has(hash)) return send(res, 402, { ...requirement, error: "payment already used" });

  try {
    const payment = await verifyPayment(server, hash, requirement);
    redeemed.add(hash);
    console.log(`paid ${payment.amount} by wallet ${payment.wallet} in ledger ${payment.ledger}, serving ${path}`);
    send(res, 200, { data: await product.serve(), receipt: payment });
  } catch (err) {
    send(res, 402, { ...requirement, error: (err as Error).message });
  }
}

createServer((req, res) => {
  handle(req, res).catch((err) => send(res, 500, { error: (err as Error).message }));
}).listen(port, () => {
  console.log(`merchant ${payTo} listening on http://localhost:${port}`);
  for (const [path, p] of Object.entries(products)) console.log(`  ${path}  ${p.price} stroops  ${p.description}`);
});
