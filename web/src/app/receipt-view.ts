/** One payment, re-checked against the ledger. */
import { TESTNET_PASSPHRASE } from "@agent/constants";
import { RpcLedger } from "@agent/ledger";
import { type Receipt, buildReceipt, verified, verifyReceipt } from "@agent/receipt";
import { feeCharged, server } from "../chain";
import { DEMO_VERIFIER, DEMO_WALLET, DEMO_WALLET_WASM } from "../config";
import { badge, banner, empty, failure, panel, skeleton } from "../ui/components";
import { esc, formatAmount, formatXlm } from "../ui/format";
import { state } from "./state";
import { txLink } from "./views";

const listed = (value: string | undefined) => (value ?? "").split(",").filter(Boolean);
const ownWasm = listed(import.meta.env.VITE_TRUSTED_WALLET_WASM_HASHES);
const ownVerifiers = listed(import.meta.env.VITE_TRUSTED_VERIFIERS);

/** The deployment's own list if it has one. Otherwise the published code, for the wallets that use its verifier. */
function trusted() {
  if (ownWasm.length && ownVerifiers.length) return { wasm: ownWasm, verifiers: ownVerifiers };
  return state.walletId === DEMO_WALLET || state.status?.verifier === DEMO_VERIFIER ? { wasm: [DEMO_WALLET_WASM], verifiers: [DEMO_VERIFIER] } : null;
}

export interface ReceiptResult {
  html: string;
  receipt?: Receipt;
}

export async function receiptResult(tx: string): Promise<ReceiptResult> {
  if (state.eventsError) return { html: failure("Payments could not be read", state.eventsError, "retry") };
  const pay = state.events?.paid.find((p) => p.tx === tx);
  if (!pay) return { html: empty("This payment is not in the range RPC still keeps", `Older payments can be looked up on the explorer: ${txLink(tx)}`) };
  if (!pay.reference) return { html: empty("No receipt", "This payment has no reference, so an older wallet made it.") };
  const view = new RpcLedger(server);
  const receipt = await buildReceipt(view, { tx, merchant: pay.merchant, asset: state.status!.token, reference: pay.reference });
  const list = trusted();
  const compare = list !== null;
  const [checks, fee] = await Promise.all([
    verifyReceipt(receipt, view, {
      walletWasmHashes: list ? list.wasm : [receipt.walletWasmHash],
      verifiers: list ? list.verifiers : [receipt.verifier],
      passphrase: TESTNET_PASSPHRASE,
    }),
    feeCharged(tx),
  ]);
  const ok = verified(checks);
  const rows: [string, string][] = [
    ["Network", "Stellar testnet"],
    ["Network fee", fee === null ? "-" : formatXlm(fee)],
    ["Transaction", txLink(tx)],
    ["Ledger", `${receipt.ledger}`],
    ["Mandate", `<a href="#/mandates/${receipt.mandateId}">#${receipt.mandateId}</a>, payment number ${esc(receipt.nonce)}`],
    ["Spent after this", formatAmount(BigInt(receipt.spentAfter))],
    ["Reference", `<span class="mono">${esc(receipt.reference)}</span>`],
  ];
  const json = encodeURIComponent(JSON.stringify(receipt, null, 2));
  return {
    receipt,
    html: `${panel({
      id: "checks",
      icon: "shield",
      title: "Checked against the ledger",
      aside: ok ? badge("ok", compare ? "Every check passed" : "Ledger checks passed") : badge("stop", "Some checks failed"),
      body: `<div class="pad">${compare ? "" : banner("warn", "This site has no trusted copy of this wallet's code or verifier, so those two were not checked. The other checks below were.")}
  <ul class="checks">${checks
    // Without a trusted list these two compare a value with itself, so they are not shown as passed.
    .filter((c) => compare || !/wallet code is RUA|verifier is trusted/.test(c.name))
    .map((c) => `<li>${badge(c.ok ? "ok" : "stop", `${c.name[0]!.toUpperCase()}${c.name.slice(1)}: ${c.ok ? "passed" : "failed"}`)}</li>`)
    .join("")}</ul></div>`,
    })}
  ${panel({
    id: "receipt-details",
    icon: "receipt",
    title: "Payment details",
    body: `<div class="pad"><dl class="doc">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
  <div class="row"><a class="btn ghost" download="rua-receipt-${esc(tx.slice(0, 8))}.json" href="data:application/json,${json}">Download receipt</a>
  <button id="show-json" type="button" class="ghost">View receipt data</button></div></div>`,
  })}`,
  };
}

export const receiptLoading = () => `${skeleton("Checking this payment against the ledger")}<p class="note">Checking on the ledger...</p>`;
