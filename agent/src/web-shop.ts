/**
 * The demo shop on the web, for agents that run in the dashboard. It asks for
 * and checks payments with the same code as the local shop in merchant.ts.
 *
 * It keeps no database. A challenge carries its own expiry and a hash of what
 * it is for, so the shop can check one it no longer remembers. That is enough:
 * the on-chain reference ties each payment to one challenge and to a secret
 * only the payer knows. Until the challenge expires the payer can fetch the
 * item again. Nobody else can, and no other item answers to it.
 */
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { rpc } from "@stellar/stellar-sdk";
import { CHALLENGE_SECONDS, type ChallengeRecord } from "./challenge-store.js";
import { type LedgerView, RpcLedger } from "./ledger.js";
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
  isHex32,
} from "./payment.js";
import { type Product, productsFrom } from "./products.js";
import type { Trust } from "./receipt.js";
import { redeem } from "./redeem.js";
import { WEB_SHOP } from "./web-shop-terms.js";

const tag = (head: Buffer, path: string) => createHash("sha256").update("rua web shop").update(head).update(path).digest().subarray(0, 16);

/** 4 bytes of expiry, 12 random bytes, and 16 bytes that tie them to one item. */
export function newChallenge(path: string, now: number): { challenge: string; expiresAt: number } {
  const expiresAt = now + CHALLENGE_SECONDS;
  const head = Buffer.concat([Buffer.alloc(4), randomBytes(12)]);
  head.writeUInt32BE(expiresAt);
  return { challenge: Buffer.concat([head, tag(head, path)]).toString("hex"), expiresAt };
}

/** The expiry inside a challenge for this item, or null if it is for another item or lasts longer than this shop allows. */
export function readChallenge(challenge: string, path: string, now: number): number | null {
  if (!isHex32(challenge)) return null;
  const bytes = Buffer.from(challenge, "hex");
  const head = bytes.subarray(0, 16);
  const expiresAt = head.readUInt32BE();
  return tag(head, path).equals(bytes.subarray(16)) && expiresAt <= now + CHALLENGE_SECONDS ? expiresAt : null;
}

export interface Shop {
  view: LedgerView;
  products: Record<string, Product>;
  trust: Trust;
}

export function liveShop(): Shop {
  const server = new rpc.Server(process.env.SHOP_RPC_URL ?? "https://soroban-testnet.stellar.org");
  return {
    view: new RpcLedger(server),
    products: productsFrom(server),
    trust: { walletWasmHashes: WEB_SHOP.walletWasmHashes, verifiers: WEB_SHOP.verifiers, passphrase: TESTNET_PASSPHRASE },
  };
}

export interface Answer {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/** One request. `base` is the shop's own address, `path` the item, such as "/network". */
export async function answer(shop: Shop, base: string, path: string, signature: string | undefined, now = Math.floor(Date.now() / 1000)): Promise<Answer> {
  const product = Object.hasOwn(shop.products, path) ? shop.products[path] : undefined;
  if (!product) return { status: 404, headers: {}, body: { error: "not found", products: Object.keys(shop.products) } };
  const { payTo, asset } = WEB_SHOP;
  const record = (challenge: string, expiresAt: number): ChallengeRecord => ({
    challenge,
    resource: path,
    amount: product.price.toString(),
    asset,
    payTo,
    network: NETWORK,
    issuedAt: expiresAt - CHALLENGE_SECONDS,
    expiresAt,
    status: "issued",
  });

  const ask = (error?: string): Answer => {
    const { challenge, expiresAt } = newChallenge(path, now);
    const r = record(challenge, expiresAt);
    const required: PaymentRequired = {
      x402Version: X402_VERSION,
      ...(error ? { error } : {}),
      resource: { url: base + path, description: product.description, mimeType: "application/json" },
      accepts: [{ scheme: SCHEME, network: NETWORK, asset, amount: r.amount, payTo, maxTimeoutSeconds: CHALLENGE_SECONDS, extra: { challenge, challengeExpiresAt: expiresAt, resource: path } }],
    };
    return { status: 402, headers: { [HEADER_REQUIRED]: encodeHeader(required) }, body: required };
  };

  if (signature === undefined) return ask();
  let payment: PaymentPayload;
  try {
    payment = decodeHeader<PaymentPayload>(signature);
  } catch {
    return ask("payment header is not valid x402");
  }
  const store = {
    get(challenge: string) {
      const expiresAt = readChallenge(challenge, path, now);
      return expiresAt === null ? undefined : record(challenge, expiresAt);
    },
    markRedeemed() {},
  };
  const result = await redeem({ store, view: shop.view, trust: shop.trust, payment, resource: path, now });
  if (!result.ok) return ask(result.reason);
  const { receipt } = result;
  const settlement: SettleResponse = { success: true, transaction: receipt.tx, network: NETWORK, payer: receipt.wallet, extra: { receipt } };
  return { status: 200, headers: { [HEADER_RESPONSE]: encodeHeader(settlement) }, body: { data: await product.serve(), receipt } };
}

let shop: Shop | undefined;

/** The web function. The item is in the path after /api/shop. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const send = (a: Answer) => {
    res.writeHead(a.status, { "content-type": "application/json", "cache-control": "no-store", ...a.headers });
    res.end(JSON.stringify(a.body, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  };
  try {
    if (req.method !== "GET") return send({ status: 405, headers: { allow: "GET" }, body: { error: "only GET" } });
    const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(",")[0]?.trim();
    const host = first(req.headers["x-forwarded-host"]) ?? req.headers.host ?? "localhost";
    const base = `${first(req.headers["x-forwarded-proto"]) ?? "http"}://${host}/api/shop`;
    const path = new URL(req.url ?? "/", base).pathname.replace(/^\/api\/shop/, "") || "/";
    send(await answer((shop ??= liveShop()), base, path, first(req.headers[HEADER_SIGNATURE])));
  } catch (err) {
    console.error(`shop error: ${(err as Error).message}`);
    send({ status: 502, headers: {}, body: { error: "the shop could not read Stellar testnet, try again" } });
  }
}
