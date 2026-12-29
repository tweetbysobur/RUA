/**
 * The agent that runs in the dashboard. It asks the shop for an item, gets a
 * proof from the prover in this browser, pays from the RUA wallet and collects
 * the item: the same steps as agent/src/agent.ts.
 */
import { Keypair, contract, rpc } from "@stellar/stellar-sdk";
import {
  HEADER_REQUIRED,
  HEADER_RESPONSE,
  HEADER_SIGNATURE,
  type PaymentPayload,
  type PaymentRequired,
  type SettleResponse,
  X402_VERSION,
  decodeHeader,
  encodeHeader,
  paymentReferenceHex,
  selectRequirements,
} from "@agent/payment";
import { WEB_SHOP } from "@agent/web-shop-terms";
import { RpcLedger } from "@agent/ledger";
import { PASSPHRASE, agentClient, ensureAccount, server } from "../chain";
import type { KeptAgent } from "./keep";
import { isRefusal, prove, randomHex } from "./prover";

export const newAgent = () => {
  const pair = Keypair.random();
  return { address: pair.publicKey(), secret: pair.secret() };
};

/** Highest network fee the agent pays for one payment: 1 XLM. */
const MAX_FEE = 10_000_000n;
const SHOP = "/api/shop";

export type Bought = { item: unknown; tx: string } | { refused: string };

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16)) as Buffer;

/** A payment that was sent must not be made again until the ledger has answered. */
async function confirmed(hash: string): Promise<void> {
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    const got = await server.getTransaction(hash).catch(() => null);
    if (got?.status === rpc.Api.GetTransactionStatus.SUCCESS) return;
    if (got?.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`The payment failed on the ledger. No money moved. Transaction ${hash}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`The payment was sent but testnet has not confirmed it. Check transaction ${hash} before you buy again.`);
}

/** Buys one item. `step` hears what the agent is doing. A refusal sends no transaction. */
export async function buy(walletId: string, mandateId: number, agent: KeptAgent, path: string, step: (text: string) => void): Promise<Bought> {
  step("Asking the shop for the item");
  const url = `${location.origin}${SHOP}${path}`;
  // Asking for the price costs nothing, so a request that got lost is made again.
  const ask = async () => (await fetch(url).catch(() => null)) ?? new Response(null, { status: 503 });
  let first = await ask();
  if (first.status >= 500 || first.status === 429) {
    await new Promise((r) => setTimeout(r, 1500));
    first = await ask();
  }
  const header = first.headers.get(HEADER_REQUIRED);
  if (first.status !== 402 || !header) throw new Error("The shop did not name a price. Try again in a minute.");
  const required = decodeHeader<PaymentRequired>(header);
  const terms = selectRequirements(required, WEB_SHOP.asset);
  if (terms.extra.resource !== path) throw new Error("The shop answered for another item.");
  const { challenge } = terms.extra;
  // The shop takes payments only from wallets it knows, so find out before paying.
  const code = await new RpcLedger(server).walletCode(walletId);
  if (!code || !WEB_SHOP.walletWasmHashes.includes(code.wasmHash) || !WEB_SHOP.verifiers.includes(code.verifier)) {
    throw new Error("The demo shop only takes payments from wallets made on this site.");
  }

  const secret = randomHex(32);
  const reference = bytes(paymentReferenceHex(challenge, secret));
  // The agent pays the network fee itself, from testnet XLM the faucet gives it.
  await ensureAccount(agent.address);
  const wallet = await agentClient(walletId, Keypair.fromSecret(agent.secret));

  // Another payment can land first. The proof is then stale, the contract
  // rejects it with error 3 before money moves, and a fresh one is made.
  let tx = "";
  for (let attempt = 1; !tx; attempt++) {
    const mandate = (await wallet.mandate({ id: mandateId })).result.unwrap();
    step("Checking your private rules and making the proof");
    let proof;
    try {
      ({ proof } = await prove({
        policy: agent.policy,
        network_passphrase: PASSPHRASE,
        wallet: walletId,
        mandate: mandateId,
        merchant: terms.payTo,
        amount: terms.amount,
        spent: mandate.spent.toString(),
        nonce: mandate.nonce.toString(),
      }));
    } catch (err) {
      if (isRefusal((err as Error).message)) return { refused: (err as Error).message };
      throw err;
    }
    step("Proof ready. The wallet contract is checking it");
    const call: contract.AssembledTransaction<unknown> = await wallet.pay({
      mandate_id: mandateId,
      merchant: terms.payTo,
      amount: BigInt(terms.amount),
      reference,
      proof: { a: bytes(proof.a), b: bytes(proof.b), c: bytes(proof.c) },
    });
    if (call.simulation && rpc.Api.isSimulationError(call.simulation)) {
      const why = call.simulation.error;
      if (attempt < 2 && /Error\(Contract, #3\)/.test(why)) continue;
      // The token contract has a number 10 of its own: the wallet holds too little.
      if (/Error\(Contract, #10\)/.test(why) && mandate.valid_until > BigInt(Math.floor(Date.now() / 1000))) throw new Error(TOO_LITTLE);
      throw new Error(contractSays(why));
    }
    if (BigInt(call.built!.fee) > MAX_FEE) throw new Error("The network fee is above 1 XLM, so the agent did not pay.");
    await call.sign();
    const sent = await server.sendTransaction(call.signed!);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error("Testnet did not take the payment. No money moved. Try again in a minute.");
    tx = sent.hash;
  }
  step("Paid. Waiting for the ledger");
  await confirmed(tx);

  step("Showing the shop the payment");
  const payment: PaymentPayload = { x402Version: X402_VERSION, resource: required.resource, accepted: terms, payload: { transaction: tx, challenge, secret } };
  // The shop reads the ledger from its own server, which can be a moment behind.
  for (let attempt = 1; ; attempt++) {
    const second = await fetch(url, { headers: { [HEADER_SIGNATURE]: encodeHeader(payment) } });
    const settled = second.headers.get(HEADER_RESPONSE);
    if (second.ok && settled && decodeHeader<SettleResponse>(settled).success) return { item: ((await second.json()) as { data: unknown }).data, tx };
    if (attempt === 6) throw new Error(`The payment went through but the shop did not hand over the item. Transaction ${tx}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}

function contractSays(error: string): string {
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(error)?.[1]);
  return REASONS[code] ?? `The wallet contract refused the payment. ${error.split("\n")[0]}`;
}
const TOO_LITTLE = "Your wallet does not hold enough for this. No money moved. Add money on Overview, then try again.";
const REASONS: Record<number, string> = {
  1: "The wallet is paused, so no agent can pay. No money moved.",
  3: "The contract did not accept the proof. No money moved. Try again.",
  8: "This mandate is paused or has ended. No money moved.",
  9: "This mandate has not started yet. No money moved.",
  10: "This mandate has ended. No money moved.",
};
