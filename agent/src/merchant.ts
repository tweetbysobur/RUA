/**
 * Demo merchant: a paid API that answers x402 402s until it sees a confirmed
 * RUA payment. The data it sells is a live snapshot of Stellar testnet read from
 * RPC, so what the agent buys is real.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { rpc } from "@stellar/stellar-sdk";
import { env, network } from "./config.js";
import {
  HEADER_REQUIRED,
  HEADER_RESPONSE,
  HEADER_SIGNATURE,
  NETWORK,
  SCHEME,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
  type PaymentRequirements,
  type SettleResponse,
  decodeHeader,
  encodeHeader,
  verifyPayment,
} from "./payment.js";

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

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

function paymentRequired(res: ServerResponse, required: PaymentRequired) {
  send(res, 402, required, { [HEADER_REQUIRED]: encodeHeader(required) });
}

/** The paid-for request must accept exactly what this merchant asked for. */
function sameTerms(a: PaymentRequirements, b: PaymentRequirements): boolean {
  return a.scheme === b.scheme && a.network === b.network && a.asset === b.asset && a.payTo === b.payTo && a.amount === b.amount;
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const product = products[path];
  if (!product) return send(res, 404, { error: "not found", products: Object.keys(products) });

  const requirements: PaymentRequirements = {
    scheme: SCHEME,
    network: NETWORK,
    asset,
    amount: product.price.toString(),
    payTo,
    maxTimeoutSeconds: 600,
    extra: {},
  };
  const required: PaymentRequired = {
    x402Version: X402_VERSION,
    resource: { url: `http://localhost:${port}${path}`, description: product.description, mimeType: "application/json" },
    accepts: [requirements],
  };

  const header = req.headers[HEADER_SIGNATURE];
  if (typeof header !== "string") return paymentRequired(res, required);

  let payment: PaymentPayload;
  try {
    payment = decodeHeader<PaymentPayload>(header);
  } catch {
    return paymentRequired(res, { ...required, error: "payment header is not valid x402" });
  }
  if (payment.x402Version !== X402_VERSION || !payment.accepted || !sameTerms(payment.accepted, requirements)) {
    return paymentRequired(res, { ...required, error: "payment does not match these terms" });
  }
  const hash = String(payment.payload?.transaction ?? "");
  if (redeemed.has(hash)) return paymentRequired(res, { ...required, error: "payment already used" });

  try {
    const verified = await verifyPayment(server, hash, requirements);
    // Mark before serving, so two requests racing with one hash get one response.
    if (redeemed.has(hash)) return paymentRequired(res, { ...required, error: "payment already used" });
    redeemed.add(hash);
    console.log(`paid ${verified.amount} by wallet ${verified.wallet} in ledger ${verified.ledger}, serving ${path}`);
    const settlement: SettleResponse = { success: true, transaction: hash, network: NETWORK, payer: verified.wallet };
    send(res, 200, { data: await product.serve(), receipt: verified }, { [HEADER_RESPONSE]: encodeHeader(settlement) });
  } catch (err) {
    paymentRequired(res, { ...required, error: (err as Error).message });
  }
}

createServer((req, res) => {
  handle(req, res).catch((err) => send(res, 500, { error: (err as Error).message }));
}).listen(port, () => {
  console.log(`merchant ${payTo} listening on http://localhost:${port}`);
  for (const [path, p] of Object.entries(products)) console.log(`  ${path}  ${p.price} stroops  ${p.description}`);
});
