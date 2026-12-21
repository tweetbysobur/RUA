import "./style.css";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { Networks as KitNetworks } from "@creit.tech/stellar-wallets-kit/types";
import { TESTNET_PASSPHRASE, toHex } from "@agent/constants";
import { RpcLedger } from "@agent/ledger";
import { buildReceipt, verified, verifyReceipt } from "@agent/receipt";
import { type Alert, DEFAULT_THRESHOLDS, type LocalBudgets, type ProverEvent, type Thresholds, computeAlerts } from "./alerts";
import { EXPLORER, type EventScan, type Mandate, STATUS_NAMES, type Status, client, readMandates, scanEvents, server, submit } from "./chain";

StellarWalletsKit.init({ modules: defaultModules(), network: KitNetworks.TESTNET });

const XLM = 10_000_000n;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ----- State. Everything here comes from the chain, the owner's own file, or local settings. -----

let walletId = "";
let ownerAddress: string | null = null;
let status: Status | null = null;
let mandates: Mandate[] = [];
let events: EventScan | null = null;
let proverEvents: ProverEvent[] = [];
/** Policies the owner loaded from disk, kept in memory only. */
const localPolicies: Record<number, { budget: bigint; limit: bigint; merchants: string[]; task: string }> = {};
const trustedWasm = (import.meta.env.VITE_TRUSTED_WALLET_WASM_HASHES ?? "").split(",").filter(Boolean);
const trustedVerifiers = (import.meta.env.VITE_TRUSTED_VERIFIERS ?? "").split(",").filter(Boolean);

function thresholds(): Thresholds {
  try {
    const t = JSON.parse(localStorage.getItem("rua.thresholds") ?? "null");
    if (t) return { ...DEFAULT_THRESHOLDS, ...t, largePayment: BigInt(t.largePayment ?? 0) };
  } catch {
    /* fall back to defaults */
  }
  return DEFAULT_THRESHOLDS;
}

// ----- Formatting -----

export function formatXlm(stroops: bigint): string {
  const sign = stroops < 0n ? "-" : "";
  const v = stroops < 0n ? -stroops : stroops;
  const frac = (v % XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${(v / XLM).toLocaleString("en-US")}${frac ? "." + frac : ""} XLM`;
}

export function parseXlm(input: string): bigint {
  const m = input.trim().match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!m) throw new Error("Enter an amount like 2 or 2.5");
  const amount = BigInt(m[1]!) * XLM + BigInt((m[2] ?? "").padEnd(7, "0"));
  if (amount <= 0n) throw new Error("Amount must be above zero");
  return amount;
}

const when = (unix: bigint | number) => new Date(Number(unix) * 1000).toLocaleString();
const txLink = (hash: string) => `<a href="${EXPLORER}/tx/${esc(hash)}" target="_blank" rel="noreferrer" class="mono">${esc(hash.slice(0, 8))}...</a>`;
const dot = (ok: boolean, label: string) => `<span class="dot ${ok ? "on" : "off"}"></span>${esc(label)}`;
const nowSec = () => Math.floor(Date.now() / 1000);

/** Stored status plus the states the clock decides. */
function mandateState(m: Mandate): { label: string; live: boolean } {
  const stored = STATUS_NAMES[m.status] ?? "Unknown";
  if (m.status >= 2) return { label: stored, live: false };
  if (BigInt(nowSec()) >= m.valid_until) return { label: "Expired", live: false };
  if (BigInt(nowSec()) < m.valid_from) return { label: "Scheduled", live: false };
  return { label: stored, live: m.status === 0 };
}

function say(text: string, error = false) {
  const el = $("message");
  el.textContent = text;
  el.classList.toggle("error", error);
}

const isOwner = () => Boolean(ownerAddress && status && ownerAddress === status.owner);

// ----- Owner actions: review, then the wallet prompt, then the ledger. -----

function act(title: string, detail: string, run: (c: Awaited<ReturnType<typeof client>>) => Promise<unknown>) {
  if (!ownerAddress) return say("Connect the owner wallet first.", true);
  const box = $("review");
  box.innerHTML = `<h2>${esc(title)}</h2><p>${esc(detail)}</p>
    <div class="row"><button id="review-go" type="button">Confirm in wallet</button><button id="review-cancel" type="button" class="ghost">Cancel</button></div>`;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest" });
  $("review-cancel").onclick = () => (box.hidden = true);
  $("review-go").onclick = async () => {
    const buttons = box.querySelectorAll("button");
    buttons.forEach((b) => (b.disabled = true));
    try {
      say("Confirm in your wallet...");
      const tx = (await run(await client(walletId, ownerAddress!))) as Parameters<typeof submit>[0];
      say("Sent, waiting for the ledger...");
      const hash = await submit(tx);
      box.innerHTML = `<p>Done. ${txLink(hash)}</p>`;
      say("");
      await load();
    } catch (err) {
      const msg = (err as Error).message;
      say(/reject|declin|cancel/i.test(msg) ? "You cancelled in your wallet." : msg, true);
      buttons.forEach((b) => (b.disabled = false));
    }
  };
}

// ----- Data -----

async function load() {
  if (!walletId) return render();
  say("Reading wallet...");
  const c = await client(walletId);
  status = (await c.status()).result;
  [mandates, events] = await Promise.all([readMandates(c, status.mandates), scanEvents(walletId)]);
  say("");
  render();
}

function alerts(): Alert[] {
  if (!events) return [];
  const budgets: LocalBudgets = {};
  for (const m of mandates) {
    const p = localPolicies[m.id];
    if (p) budgets[m.id] = { budget: p.budget, validFrom: Number(m.valid_from), validUntil: Number(m.valid_until) };
  }
  return computeAlerts(events.paid, events.other, proverEvents, thresholds(), budgets);
}

// ----- Views -----

function render() {
  const route = location.hash.replace(/^#\/?/, "").split("/");
  $("wallet-view").hidden = !status;
  $("review").hidden = true;
  if (!status) return;
  const view = $("view");
  const [page, arg] = route;
  if (page === "mandates" && arg === "new") view.innerHTML = newMandateView();
  else if (page === "mandates" && arg) view.innerHTML = mandateView(Number(arg));
  else if (page === "mandates") view.innerHTML = mandatesView();
  else if (page === "activity") view.innerHTML = activityView();
  else if (page === "receipt" && arg) {
    view.innerHTML = `<h2>Receipt</h2><p class="message">Checking on the ledger...</p>`;
    receiptView(arg).then((html) => (view.innerHTML = html)).catch((e) => (view.innerHTML = `<p class="error">${esc((e as Error).message)}</p>`));
  } else if (page === "alerts") view.innerHTML = alertsView();
  else view.innerHTML = overviewView();
  document.querySelectorAll<HTMLAnchorElement>("nav a").forEach((a) => a.classList.toggle("here", a.hash.split("/")[1] === (page || "")));
  wire(page ?? "", arg);
}

function overviewView(): string {
  const s = status!;
  const counts = mandates.reduce<Record<string, number>>((acc, m) => ((acc[mandateState(m).label] = (acc[mandateState(m).label] ?? 0) + 1), acc), {});
  const top = alerts().filter((a) => a.level === "action").slice(0, 3);
  const recovering = s.recovery_eta > 0n;
  return `
  <dl class="doc">
    <div><dt>Balance</dt><dd class="amount">${formatXlm(s.balance)}</dd></div>
    <div><dt>Agent payments</dt><dd>${s.paused ? dot(false, "Paused by owner") : dot(true, "Allowed")}</dd></div>
    <div><dt>Mandates</dt><dd>${s.mandates === 0 ? "None yet" : Object.entries(counts).map(([k, v]) => `${v} ${esc(k)}`).join(", ")}</dd></div>
    <div><dt>Owner</dt><dd class="mono">${esc(s.owner)}${s.pending_owner ? `<small>Proposed new owner: ${esc(s.pending_owner)}</small>` : ""}</dd></div>
    <div><dt>Recovery</dt><dd>${s.recovery ? `<span class="mono">${esc(s.recovery)}</span><small>Delay ${Number(s.recovery_delay) / 60} minutes</small>` : "Not set"}
      ${recovering ? `<small class="attention">Recovery to ${esc(s.recovery_new_owner)} can finish after ${when(s.recovery_eta)}</small>` : ""}</dd></div>
    <div><dt>Verifier</dt><dd class="mono">${esc(s.verifier)}</dd></div>
  </dl>
  ${top.length ? `<h2>Needs a look</h2><ul class="alerts">${top.map(alertItem).join("")}</ul>` : ""}
  ${
    isOwner()
      ? `<section class="controls"><h2>Owner</h2>
    <div class="row"><button id="toggle-pause" type="button">${s.paused ? "Resume agent payments" : "Pause all agent payments"}</button>
    ${recovering ? `<button id="cancel-recovery" type="button" class="ghost">Cancel recovery</button>` : ""}</div>
    <form id="withdraw" class="row"><input id="withdraw-amount" inputmode="decimal" placeholder="Amount in XLM" required /><button type="submit">Withdraw to my wallet</button></form>
    <form id="propose" class="row"><input id="propose-owner" placeholder="New owner G..." required /><button type="submit" class="ghost">Propose new owner</button></form>
    <form id="recovery" class="row"><input id="recovery-address" placeholder="Recovery address G... (empty to remove)" /><input id="recovery-minutes" inputmode="numeric" placeholder="Delay in minutes, 10 or more" /><button type="submit" class="ghost">Set recovery</button></form>
  </section>`
      : ownerAddress && s.pending_owner === ownerAddress
        ? `<section class="controls"><h2>You were proposed as owner</h2><button id="accept-owner" type="button">Accept ownership</button></section>`
        : ""
  }`;
}

function mandatesView(): string {
  const rows = mandates
    .slice()
    .reverse()
    .map((m) => {
      const st = mandateState(m);
      return `<tr><td><a href="#/mandates/${m.id}">#${m.id}</a></td><td>${dot(st.live, st.label)}</td><td class="mono">${esc(m.agent.slice(0, 6))}...${esc(m.agent.slice(-4))}</td>
        <td>${when(m.valid_until)}</td><td class="num">${formatXlm(m.spent)}</td><td class="num">${m.nonce}</td></tr>`;
    })
    .join("");
  return `<div class="row spread"><h2>Mandates</h2>${isOwner() ? `<a class="button" href="#/mandates/new">New mandate</a>` : ""}</div>
  ${
    mandates.length
      ? `<table class="payments"><thead><tr><th>Id</th><th>Status</th><th>Agent</th><th>Ends</th><th class="num">Spent</th><th class="num">Payments</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="empty">No mandates yet. Write a policy with <code>zkpay new-policy</code>, then create a mandate here with its commitment.</p>`
  }`;
}

function mandateView(id: number): string {
  const m = mandates.find((x) => x.id === id);
  if (!m) return `<p class="empty">No mandate #${id} in this wallet.</p>`;
  const st = mandateState(m);
  const local = localPolicies[id];
  const pays = (events?.paid ?? []).filter((p) => p.mandate === id).reverse();
  const terminal = m.status >= 2;
  return `<h2>Mandate #${id}</h2>
  <dl class="doc">
    <div><dt>Status</dt><dd>${dot(st.live, st.label)}</dd></div>
    <div><dt>Agent</dt><dd class="mono">${esc(m.agent)}</dd></div>
    <div><dt>Window</dt><dd>${when(m.valid_from)} to ${when(m.valid_until)}</dd></div>
    <div><dt>Spent</dt><dd class="amount">${formatXlm(m.spent)}<small>${m.nonce} payments</small></dd></div>
    <div><dt>Policy commitment</dt><dd><span class="mono">${toHex(m.commitment)}</span><small>The merchants, limits and task behind it stay with the owner.</small></dd></div>
    ${
      local
        ? `<div><dt>From your file</dt><dd>Budget ${formatXlm(local.budget)}, remaining ${formatXlm(local.budget - m.spent)}<br/>Per payment up to ${formatXlm(local.limit)}<br/>Task: ${esc(local.task)}<br/><span class="mono">${local.merchants.map(esc).join("<br/>")}</span>
          <small>Loaded in this browser only. Not checked against the commitment.</small></dd></div>`
        : `<div><dt>Budget</dt><dd>Private. <label class="file">Load your policy file<input id="policy-file" type="file" accept="application/json" /></label><small>Read in this browser only, never uploaded.</small></dd></div>`
    }
  </dl>
  ${
    isOwner() && !terminal
      ? `<section class="controls"><h2>Owner</h2><div class="row">
      ${m.status === 0 ? `<button id="m-pause" type="button">Pause mandate</button>` : `<button id="m-resume" type="button">Resume mandate</button>`}
      <button id="m-complete" type="button" class="ghost">Mark task complete</button>
      <button id="m-revoke" type="button" class="danger">Revoke</button></div>
      <form id="m-window" class="row"><input id="m-until" type="datetime-local" required /><button type="submit" class="ghost">Change end time</button></form>
      <form id="m-policy" class="row"><input id="m-commitment" placeholder="New policy commitment (64 hex characters)" required /><button type="submit" class="ghost">Replace policy</button></form>
    </section>`
      : ""
  }
  <h2>Payments under this mandate</h2>${paymentsTable(pays)}`;
}

function newMandateView(): string {
  if (!isOwner()) return `<p class="empty">Connect the owner wallet to create a mandate.</p>`;
  return `<h2>New mandate</h2>
  <p class="empty">First write the private policy on your machine:<br/><code>zkpay new-policy --merchant G... --per-payment-limit 50000000 --budget 200000000 --task "label" --out mandates/name.json</code><br/>It prints the commitment. The policy file stays with you and your prover.</p>
  <form id="create" class="stack">
    <label>Agent address<input id="c-agent" placeholder="G..." required /></label>
    <label>Policy commitment<input id="c-commitment" placeholder="64 hex characters" required /></label>
    <label>Starts<input id="c-from" type="datetime-local" required /></label>
    <label>Ends<input id="c-until" type="datetime-local" required /></label>
    <div class="row"><button type="submit">Review</button></div>
  </form>`;
}

function paymentsTable(pays: EventScan["paid"]): string {
  if (!pays.length) return `<p class="empty">No payments in the range RPC still keeps. Run <code>scripts/start.sh</code> to have the agent buy from the demo merchant.</p>`;
  return `<table class="payments"><thead><tr><th>Time</th><th>Mandate</th><th>Merchant</th><th class="num">Amount</th><th>Receipt</th></tr></thead><tbody>
  ${pays
    .map(
      (p) => `<tr><td>${when(p.at)}</td><td><a href="#/mandates/${p.mandate}">#${p.mandate}</a></td><td class="mono">${esc(p.merchant)}</td>
      <td class="num">${formatXlm(p.amount)}</td><td><a href="#/receipt/${esc(p.tx)}">Check</a> ${txLink(p.tx)}</td></tr>`,
    )
    .join("")}</tbody></table>`;
}

function activityView(): string {
  const range = events ? `<small>Ledgers ${events.fromLedger} to ${events.toLedger}, the range public RPC still keeps.</small>` : "";
  return `<h2>Activity</h2>${range}${paymentsTable([...(events?.paid ?? [])].reverse())}
  <h2>Changes</h2>${
    events?.other.length
      ? `<ul class="changes">${[...events.other]
          .reverse()
          .map((e) => `<li>${when(e.at)}: ${esc(e.detail)} ${txLink(e.tx)}</li>`)
          .join("")}</ul>`
      : `<p class="empty">No changes in that range.</p>`
  }`;
}

async function receiptView(tx: string): Promise<string> {
  const pay = events?.paid.find((p) => p.tx === tx);
  if (!pay?.reference) return `<p class="empty">This payment has no reference, so it was made by an older wallet.</p>`;
  const view = new RpcLedger(server);
  const receipt = await buildReceipt(view, { tx, merchant: pay.merchant, asset: status!.token, reference: pay.reference });
  const compare = trustedWasm.length > 0 && trustedVerifiers.length > 0;
  const checks = await verifyReceipt(receipt, view, {
    walletWasmHashes: compare ? trustedWasm : [receipt.walletWasmHash],
    verifiers: compare ? trustedVerifiers : [receipt.verifier],
    passphrase: TESTNET_PASSPHRASE,
  });
  const ok = verified(checks);
  const json = encodeURIComponent(JSON.stringify(receipt, null, 2));
  return `<h2>Receipt</h2>
  <p>${ok ? dot(true, "Every check passed against the ledger") : dot(false, "Some checks failed")}</p>
  ${compare ? "" : `<p class="attention">Wallet code and verifier were not compared with a trusted list. Set VITE_TRUSTED_WALLET_WASM_HASHES and VITE_TRUSTED_VERIFIERS to compare them.</p>`}
  <ul class="checks">${checks.map((c) => `<li>${dot(c.ok, c.name)}</li>`).join("")}</ul>
  <dl class="doc">${Object.entries(receipt)
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd></div>`)
    .join("")}</dl>
  <a class="button ghost" download="rua-receipt-${esc(tx.slice(0, 8))}.json" href="data:application/json,${json}">Download receipt</a>`;
}

function alertItem(a: Alert): string {
  return `<li class="${a.level}"><span>${when(a.at)}</span> ${esc(a.title)}${a.detail ? `<small>${esc(a.detail)}</small>` : ""}${a.mandate ? ` <a href="#/mandates/${a.mandate}">Open mandate</a>` : ""}</li>`;
}

function alertsView(): string {
  const t = thresholds();
  const list = alerts();
  return `<h2>Alerts</h2>
  <p class="empty">Alerts only inform you. They never change a mandate or stop a payment. The contract does that.</p>
  ${list.length ? `<ul class="alerts">${list.map(alertItem).join("")}</ul>` : `<p class="empty">Nothing to report in the range RPC still keeps.</p>`}
  <h2>Refusals from your prover</h2>
  <form id="prover" class="row"><input id="prover-url" value="http://127.0.0.1:4030" /><input id="admin-token" type="password" placeholder="Admin token from agent/owner.env" autocomplete="off" /><button type="submit" class="ghost">Read</button></form>
  <small>The admin token stays in this tab's memory.</small>
  <h2>Thresholds</h2>
  <form id="thresholds" class="row">
    <label>Burst<input id="t-count" inputmode="numeric" value="${t.burstCount}" /></label>
    <label>within minutes<input id="t-minutes" inputmode="numeric" value="${t.burstMinutes}" /></label>
    <label>Alert above XLM (0 is off)<input id="t-large" inputmode="decimal" value="${t.largePayment ? formatXlm(t.largePayment).replace(" XLM", "") : "0"}" /></label>
    <button type="submit" class="ghost">Save in this browser</button>
  </form>`;
}

// ----- Wiring -----

function onSubmit(id: string, fn: () => void) {
  const f = document.getElementById(id);
  if (f) f.addEventListener("submit", (ev) => (ev.preventDefault(), fn()));
}
function onClick(id: string, fn: () => void) {
  const b = document.getElementById(id);
  if (b) b.addEventListener("click", fn);
}
const value = (id: string) => ($(id) as HTMLInputElement).value.trim();
const unix = (id: string) => BigInt(Math.floor(new Date(value(id)).getTime() / 1000));
function hex32(s: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(s)) throw new Error("A commitment is 64 hex characters, as zkpay prints it");
  return Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16))) as Buffer;
}
const guard = (fn: () => void) => () => {
  try {
    fn();
  } catch (e) {
    say((e as Error).message, true);
  }
};

function wire(page: string, arg?: string) {
  const s = status!;
  onClick("toggle-pause", () =>
    act(s.paused ? "Resume agent payments" : "Pause all agent payments", s.paused ? "Mandates can be used again." : "No agent can pay under any mandate until you resume.", (c) =>
      c.set_paused({ paused: !s.paused }),
    ),
  );
  onClick("cancel-recovery", () => act("Cancel recovery", "Ownership stays with you. Payments stay paused until you resume them.", (c) => c.cancel_recovery()));
  onClick("accept-owner", () => act("Accept ownership", `You become the owner of ${walletId}.`, (c) => c.accept_owner()));
  onSubmit(
    "withdraw",
    guard(() => {
      const amount = parseXlm(value("withdraw-amount"));
      act(`Withdraw ${formatXlm(amount)}`, `Sent to ${ownerAddress}. Not limited by any mandate.`, (c) => c.withdraw({ to: ownerAddress!, amount }));
    }),
  );
  onSubmit("propose", () => {
    const next = value("propose-owner");
    act("Propose a new owner", `${next} becomes owner once they accept from their own wallet.`, (c) => c.propose_owner({ new_owner: next }));
  });
  onSubmit(
    "recovery",
    guard(() => {
      const address = value("recovery-address");
      const minutes = BigInt(value("recovery-minutes") || "0");
      if (address && minutes < 10n) throw new Error("The delay must be at least 10 minutes on this testnet build");
      act(
        address ? "Set recovery" : "Remove recovery",
        address ? `${address} can start taking over after you lose your key. You can cancel within ${minutes} minutes.` : "Nobody can recover this wallet if you lose your key.",
        (c) => c.set_recovery({ recovery: address || undefined, delay: minutes * 60n }),
      );
    }),
  );

  if (page === "mandates" && arg && arg !== "new") {
    const id = Number(arg);
    onClick("m-pause", () => act(`Pause mandate #${id}`, "The agent cannot pay under it until you resume.", (c) => c.set_mandate_status({ id, status: 1 })));
    onClick("m-resume", () => act(`Resume mandate #${id}`, "The agent can pay under it again.", (c) => c.set_mandate_status({ id, status: 0 })));
    onClick("m-complete", () => act(`Mark mandate #${id} complete`, "This cannot be undone. Proofs made for it stop working.", (c) => c.complete_mandate({ id })));
    onClick("m-revoke", () => act(`Revoke mandate #${id}`, "This cannot be undone. Proofs made for it stop working.", (c) => c.revoke_mandate({ id })));
    onSubmit(
      "m-window",
      guard(() => {
        const until = unix("m-until");
        act(`Change the end of mandate #${id}`, `It will end ${when(until)}.`, (c) => c.set_mandate_window({ id, valid_until: until }));
      }),
    );
    onSubmit(
      "m-policy",
      guard(() => {
        const commitment = hex32(value("m-commitment"));
        act(`Replace the policy of mandate #${id}`, "Every proof made under the old policy stops working. Give the new policy file to your prover first.", (c) =>
          c.replace_mandate_policy({ id, commitment }),
        );
      }),
    );
    const file = document.getElementById("policy-file") as HTMLInputElement | null;
    file?.addEventListener("change", async () => {
      try {
        const p = JSON.parse(await file.files![0]!.text()) as { budget: string; per_payment_limit: string; merchants: string[]; task: string };
        localPolicies[id] = { budget: BigInt(p.budget), limit: BigInt(p.per_payment_limit), merchants: p.merchants, task: p.task };
        render();
      } catch {
        say("That file is not a zkpay policy file.", true);
      }
    });
  }
  onSubmit(
    "create",
    guard(() => {
      const agent = value("c-agent");
      const commitment = hex32(value("c-commitment"));
      const from = unix("c-from");
      const until = unix("c-until");
      if (until <= from) throw new Error("The end must be after the start");
      act("Create mandate", `Agent ${agent} may pay from ${when(from)} until ${when(until)}, within the policy behind this commitment.`, (c) =>
        c.create_mandate({ agent, commitment, valid_from: from, valid_until: until }),
      );
    }),
  );
  onSubmit("prover", async () => {
    try {
      const res = await fetch(new URL("/admin/events", value("prover-url")), { headers: { authorization: `Bearer ${value("admin-token")}` } });
      if (!res.ok) throw new Error(res.status === 401 ? "The prover did not accept that admin token." : `Prover answered ${res.status}`);
      proverEvents = ((await res.json()) as { events: ProverEvent[] }).events;
      say(`Read ${proverEvents.length} prover events.`);
      render();
    } catch (e) {
      say((e as Error).message, true);
    }
  });
  onSubmit(
    "thresholds",
    guard(() => {
      const large = value("t-large");
      const t = { burstCount: Number(value("t-count")), burstMinutes: Number(value("t-minutes")), largePayment: (large === "0" ? 0n : parseXlm(large)).toString() };
      if (!(t.burstCount >= 2 && t.burstMinutes >= 1)) throw new Error("A burst needs at least 2 payments and 1 minute");
      localStorage.setItem("rua.thresholds", JSON.stringify(t));
      say("Saved in this browser.");
      render();
    }),
  );
}

$("lookup").addEventListener("submit", (ev) => {
  ev.preventDefault();
  walletId = ($("wallet-id") as HTMLInputElement).value.trim();
  history.replaceState(null, "", `?wallet=${encodeURIComponent(walletId)}${location.hash}`);
  load().catch((err) => say(`Could not read this wallet: ${(err as Error).message}`, true));
});

$("connect").addEventListener("click", async () => {
  try {
    const { address } = await StellarWalletsKit.authModal();
    ownerAddress = address;
    $("connect").textContent = `${address.slice(0, 4)}...${address.slice(-4)}`;
    if (status && address !== status.owner && address !== status.pending_owner) say("This account is not the owner, so owner controls stay hidden.");
    render();
  } catch (err) {
    say((err as Error).message, true);
  }
});

window.addEventListener("hashchange", render);

const preset = new URLSearchParams(location.search).get("wallet") ?? import.meta.env.VITE_WALLET_ID;
if (preset) {
  ($("wallet-id") as HTMLInputElement).value = preset;
  walletId = preset;
  load().catch((err) => say(`Could not read this wallet: ${(err as Error).message}`, true));
}
