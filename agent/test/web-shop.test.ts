import assert from "node:assert/strict";
import { test } from "node:test";
import { rpc } from "@stellar/stellar-sdk";
import { HEADER_REQUIRED, type PaymentRequired, TESTNET_PASSPHRASE, X402_VERSION, decodeHeader, encodeHeader, paymentReference } from "../src/payment.js";
import { productsFrom } from "../src/products.js";
import { type Shop, answer, newChallenge, readChallenge } from "../src/web-shop.js";
import { WEB_SHOP } from "../src/web-shop-terms.js";
import { COMMITMENT, FakeLedger, WALLET, hex32 } from "./fixtures.js";

const NOW = 1_800_000_000;
const BASE = "https://shop.example/api/shop";

function newShop() {
  const view = new FakeLedger();
  view.code.set(WALLET, { wasmHash: WEB_SHOP.walletWasmHashes[0]!, verifier: WEB_SHOP.verifiers[0]! });
  const item = (price: bigint) => ({ price, description: "item", serve: async () => "the item" });
  const shop: Shop = {
    view,
    products: { "/network": item(1_000_000n), "/fees": item(2_000_000n) },
    trust: { walletWasmHashes: WEB_SHOP.walletWasmHashes, verifiers: WEB_SHOP.verifiers, passphrase: TESTNET_PASSPHRASE },
  };
  return { shop, view };
}

/** Ask for an item and pay for it on the fake ledger. */
async function pay(shop: Shop, view: FakeLedger, path = "/network", amount = 1_000_000n) {
  const asked = await answer(shop, BASE, path, undefined, NOW);
  assert.equal(asked.status, 402);
  const accepted = decodeHeader<PaymentRequired>(asked.headers[HEADER_REQUIRED]!).accepts[0]!;
  const { challenge } = accepted.extra;
  const secret = hex32();
  const tx = hex32();
  view.txs.set(tx, {
    status: "SUCCESS",
    ledger: 1,
    closeTime: NOW + 5,
    events: [
      { contractId: WEB_SHOP.asset, topics: ["transfer", WALLET, WEB_SHOP.payTo, "native"], data: amount },
      { contractId: WALLET, topics: ["paid", WEB_SHOP.payTo, 1], data: { amount, spent: amount, nonce: 0n, reference: paymentReference(challenge, secret), commitment: COMMITMENT } },
    ],
  });
  const header = (change: object = {}) => encodeHeader({ x402Version: X402_VERSION, accepted, payload: { transaction: tx, challenge, secret, ...change } });
  return { header, challenge, accepted };
}
const reason = (a: { body: unknown }) => (a.body as { error?: string }).error;

test("the web shop serves whoever paid, and the payer may fetch again", async () => {
  const { shop, view } = newShop();
  const p = await pay(shop, view);
  for (const later of [10, 60]) {
    const served = await answer(shop, BASE, "/network", p.header(), NOW + later);
    assert.equal(served.status, 200);
    assert.equal((served.body as { data: string }).data, "the item");
  }
});

test("a copied payment, another item and a late claim buy nothing", async () => {
  const { shop, view } = newShop();
  const p = await pay(shop, view);
  assert.match(reason(await answer(shop, BASE, "/network", p.header({ secret: hex32() }), NOW + 10))!, /no payment with this challenge/);
  assert.match(reason(await answer(shop, BASE, "/fees", p.header(), NOW + 10))!, /unknown challenge/);
  assert.match(reason(await answer(shop, BASE, "/network", p.header(), NOW + 700))!, /expired/);
  const short = await pay(shop, view, "/network", 1n);
  assert.match(reason(await answer(shop, BASE, "/network", short.header(), NOW + 10))!, /differs from the price/);
  assert.match(reason(await answer(shop, BASE, "/network", "???", NOW))!, /not valid x402/);
});

test("only wallets that run the published code can pay", async () => {
  const { shop, view } = newShop();
  const p = await pay(shop, view);
  view.code.set(WALLET, { wasmHash: hex32(), verifier: WEB_SHOP.verifiers[0]! });
  assert.match(reason(await answer(shop, BASE, "/network", p.header(), NOW + 10))!, /not a trusted RUA wallet/);
});

test("a challenge fits one item and cannot be stretched", () => {
  const { challenge, expiresAt } = newChallenge("/network", NOW);
  assert.equal(readChallenge(challenge, "/network", NOW), expiresAt);
  assert.equal(readChallenge(challenge, "/fees", NOW), null);
  assert.equal(readChallenge(`ffffffff${challenge.slice(8)}`, "/network", NOW), null);
  // One made in the future lasts longer than the shop allows today.
  assert.equal(readChallenge(newChallenge("/network", NOW + 9999).challenge, "/network", NOW), null);
});

test("items the shop does not sell do not exist, inherited names included", async () => {
  const { shop } = newShop();
  for (const path of ["/nope", "/", "constructor"]) assert.equal((await answer(shop, BASE, path, undefined, NOW)).status, 404);
});

test("the prices the dashboard shows are the prices the shop asks", () => {
  const products = productsFrom({} as rpc.Server);
  assert.deepEqual(Object.fromEntries(WEB_SHOP.items.map((i) => [i.path, i.price])), Object.fromEntries(Object.entries(products).map(([path, p]) => [path, p.price])));
});
