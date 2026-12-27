/** Every dashboard screen, as HTML built from state. Reads only, no side effects. */
import { toHex } from "@agent/constants";
import type { Alert } from "../alerts";
import { EXPLORER, type EventScan, type Mandate } from "../chain";
import { badge, banner, empty, failure, skeleton } from "../ui/components";
import { DEMO_WALLET, REPOSITORY } from "../config";
import { mark } from "../ui/brand";
import { assetUnit, esc, formatAmount, formatUnits, short, when } from "../ui/format";
import { icon } from "../ui/icons";
import { coin, key, scene, traveller } from "../ui/scene";
import { type AgentSummary, agentsFrom, mandateState, share, totalBy, windowPassed } from "./logic";
import { alerts, isOwner, nowSec, state, thresholds } from "./state";

type Payment = EventScan["paid"][number];

export const txLink = (hash: string) => `<a href="${EXPLORER}/tx/${esc(hash)}" target="_blank" rel="noreferrer" class="mono">${esc(hash)}</a>`;
const contractLink = (id: string) => `<a href="${EXPLORER}/contract/${esc(id)}" target="_blank" rel="noreferrer" class="mono">${esc(id)}</a>`;
const mono = (s: string) => `<span class="mono">${esc(s)}</span>`;
const title = (text: string, action = "") => `<div class="page-head"><h1 tabindex="-1">${esc(text)}</h1>${action}</div>`;
const section = (text: string, body: string, more = "") => `<section class="block"><div class="card-head"><h2>${esc(text)}</h2>${more}</div>${body}</section>`;
const plural = (n: number | bigint, word: string) => `${n} ${word}${Number(n) === 1 ? "" : "s"}`;
export const rangeNote = () => (state.events ? `Ledgers ${state.events.fromLedger} to ${state.events.toLedger}, the range public RPC still keeps.` : "");

/** Why the owner controls on a screen are missing. */
function permission(): string {
  if (isOwner()) return "";
  if (!state.ownerAddress) return `<p class="note">You are reading a public testnet wallet. Sign in to make changes or open your own.</p>`;
  if (state.status?.pending_owner === state.ownerAddress) return "";
  return banner("warn", "The connected account is not the owner. You can read this wallet but not change it.");
}

// ----- Cards. A card and its detail header share data-entity so one can become the other. -----

export function mandateCard(m: Mandate, linked = true, level: 2 | 3 = 3): string {
  const st = mandateState(m, nowSec());
  const name = `Mandate #${m.id}`;
  const heading = linked ? `<h${level} data-part="title"><a class="stretch" href="#/mandates/${m.id}">${name}</a></h${level}>` : `<h1 data-part="title" tabindex="-1">${name}</h1>`;
  const art = scene({ seed: toHex(m.commitment), width: linked ? 360 : 640, height: linked ? 116 : 150, gate: st.live && !state.status?.paused ? "open" : "shut", walker: windowPassed(m, nowSec()) });
  return `<article class="card art ${linked ? "link" : "head"}" data-entity="mandate:${m.id}">
    ${art}
    <div class="card-head">${heading}${badge(st.tone, st.label)}</div>
    <div><div class="amount small" data-part="amount">${formatAmount(m.spent)}</div><div class="note">spent in ${plural(m.nonce, "payment")}</div></div>
    <dl class="doc"><div><dt>Agent</dt><dd>${mono(m.agent)}</dd></div>${linked ? `<div><dt>Ends</dt><dd>${when(m.valid_until)}</dd></div>` : ""}</dl>
  </article>`;
}

function agentCard(a: AgentSummary, linked = true): string {
  // Linked agent cards sit directly under the page heading.
  const heading = linked
    ? `<h2 data-part="title" class="address"><a class="stretch mono" href="#/agents/${esc(a.address)}">${esc(a.address)}</a></h2>`
    : `<h1 data-part="title" class="address" tabindex="-1"><span class="sr-only">Agent </span>${mono(a.address)}</h1>`;
  // One traveller for each mandate the agent can use now.
  const width = linked ? 360 : 640;
  const people = (ground: (x: number) => number) =>
    Array.from({ length: Math.min(a.live, 6) }, (_, i) => width * 0.3 + i * 34).map((x) => traveller(x, ground(x) + 10, 38)).join("");
  return `<article class="card art ${linked ? "link" : "head"}" data-entity="agent:${esc(a.address)}">
    ${scene({ seed: a.address, width, height: linked ? 116 : 150, prop: people })}
    ${heading}
    <div><div class="amount small" data-part="amount">${formatAmount(a.spent)}</div><div class="note">spent in ${plural(a.payments, "payment")}</div></div>
    <div>${badge(a.live ? "ok" : "plain", `${a.live} of ${plural(a.mandates.length, "mandate")} active`)}</div>
  </article>`;
}

export function paymentCard(tx: string, pay: Payment | undefined): string {
  return `<div class="card head ticket" data-entity="payment:${esc(tx)}">
    <h1 tabindex="-1" data-part="title">Receipt</h1>
    ${
      pay
        ? `<div class="amount" data-part="amount">${formatAmount(pay.amount)}</div>
    <dl class="doc"><div><dt>Paid to</dt><dd>${mono(pay.merchant)}</dd></div><div><dt>When</dt><dd>${when(pay.at)}</dd></div></dl>`
        : ""
    }
  </div>`;
}

export function paymentsTable(pays: Payment[], mandateColumn = true): string {
  if (state.eventsError) return failure("Payments could not be read", state.eventsError, "retry");
  if (!pays.length) {
    return empty("No payments in the range RPC still keeps", "They appear here once an agent pays from this wallet.");
  }
  return `<div class="card table-card"><table class="payments ${mandateColumn ? "" : "one-mandate"}" role="table"><thead role="rowgroup"><tr role="row">
    <th role="columnheader">Amount</th><th role="columnheader">Time</th><th role="columnheader">Merchant</th>${mandateColumn ? `<th role="columnheader">Mandate</th>` : ""}<th role="columnheader">Status</th></tr></thead><tbody role="rowgroup">
  ${pays
    .map(
      (p) => `<tr role="row" data-entity="payment:${esc(p.tx)}">
      <td role="cell" data-label="Amount"><strong data-part="amount">${formatAmount(p.amount)}</strong></td>
      <td role="cell" data-label="Time">${when(p.at)}</td>
      <td role="cell" class="wide" data-label="Merchant">${mono(p.merchant)}</td>
      ${mandateColumn ? `<td role="cell" data-label="Mandate"><a href="#/mandates/${p.mandate}">#${p.mandate}</a></td>` : ""}
      <td role="cell" data-label="Status">${badge("ok", "Confirmed")}<br /><a href="#/receipt/${esc(p.tx)}" data-part="title">Check receipt<span class="sr-only"> for ${formatAmount(p.amount)}, ${when(p.at)}</span></a></td></tr>`,
    )
    .join("")}</tbody></table></div>`;
}

export function alertList(list: Alert[]): string {
  return `<ul class="alerts">${list
    .map(
      (a) => `<li>${badge(a.level === "action" ? "warn" : "plain", a.level === "action" ? "Needs action" : "Info")}
      <div><strong>${esc(a.title)}</strong>${a.detail ? `<div>${esc(a.detail)}</div>` : ""}
      <span class="note">${when(a.at)}${a.mandate ? ` · <a href="#/mandates/${a.mandate}">Open mandate #${a.mandate}</a>` : ""}</span></div></li>`,
    )
    .join("")}</ul>`;
}

// ----- Screens -----

const addMoneyForm = (first: boolean) =>
  `<form id="add-money" class="row"><label>Amount in ${assetUnit()}<input id="add-amount" inputmode="decimal" ${first ? `value="10"` : ""} required /></label><button type="submit" class="${first ? "" : "ghost"}">Add test money</button></form>`;

/** For a new wallet: what is left before an agent can pay from it. */
function firstSteps(funded: boolean): string {
  return section(
    "Three steps before your agent can pay",
    `<ol class="first-steps card">
    <li><h3>Add test money ${funded ? badge("ok", "Done") : ""}</h3>${funded ? "" : `<p class="note">It moves from your account into this wallet. Testnet money has no value.</p>${addMoneyForm(true)}`}</li>
    <li><h3>Set up your agent</h3><p class="note">Your agent, your private rules and the program that checks them run on your computer. <a href="${REPOSITORY}/blob/main/docs/your-own-agent.md#use-the-wallet-you-made-on-the-website" target="_blank" rel="noreferrer">Follow the guide</a></p></li>
    <li><h3>Give it a mandate</h3><p class="note">Name the agent, its rules and when they end. <a href="#/mandates/new">New mandate</a></p></li>
  </ol>`,
  );
}

export function overviewView(): string {
  const s = state.status!;
  const top = alerts().filter((a) => a.level === "action").slice(0, 3);
  const live = state.mandates.filter((m) => !["Revoked", "Completed", "Expired"].includes(mandateState(m, nowSec()).label));
  const recent = [...(state.events?.paid ?? [])].reverse().slice(0, 5);
  return `${title("Overview")}
  ${s.recovery_eta > 0n ? banner("stop", `A recovery to ${mono(s.recovery_new_owner ?? "")} can finish after ${when(s.recovery_eta)}. <a href="#/security">Review it</a>`) : ""}
  <div class="card balance">
    ${scene({ seed: state.walletId, width: 480, height: 200, gate: s.paused ? "shut" : "open", gateAt: 0.62 })}
    <div><div class="note">Wallet balance</div><div class="amount">${formatAmount(s.balance)}</div></div>
    <div class="card-head">${s.paused ? badge("stop", "Agent payments paused by owner") : badge("ok", "Agent payments allowed")}
    ${isOwner() ? `<button id="toggle-pause" type="button" class="${s.paused ? "" : "ghost"}">${s.paused ? "Resume agent payments" : "Pause all agent payments"}</button>` : ""}</div>
    ${s.pending_owner && s.pending_owner === state.ownerAddress ? `<button id="accept-owner" type="button">Accept ownership</button>` : ""}
    ${permission()}
  </div>
  ${isOwner() && !state.mandates.length ? firstSteps(s.balance > 0n) : ""}
  ${top.length ? section("Needs a look", `<div class="card risk">${alertList(top)}</div>`, `<a href="#/alerts">All alerts</a>`) : ""}
  ${section(
    "Open mandates",
    live.length
      ? `<div class="grid">${live.slice(-3).reverse().map((m) => mandateCard(m)).join("")}</div>`
      : empty("No open mandates", `Every mandate has ended, or none was created. <a href="#/mandates">See mandates</a>`),
    `<a href="#/mandates">All mandates</a>`,
  )}
  ${section("Recent payments", paymentsTable(recent), `<a href="#/activity">All payments</a>`)}`;
}

export function agentsView(): string {
  const list = agentsFrom(state.mandates, nowSec());
  return `${title("Agents")}
  <p class="note">An agent here is an address that holds at least one mandate from this wallet.</p>
  ${list.length ? `<div class="grid">${list.map((a) => agentCard(a)).join("")}</div>` : empty("No agents yet", `Create a mandate for an agent address. <a href="#/mandates/new">New mandate</a>`)}`;
}

export function agentView(address: string): string {
  const agent = agentsFrom(state.mandates, nowSec()).find((a) => a.address === address);
  if (!agent) return `${title("Agent")}${empty("No mandate for this agent", `<a href="#/agents">Back to agents</a>`)}`;
  const own = state.mandates.filter((m) => m.agent === address).reverse();
  return `<a href="#/agents">Agents</a>${agentCard(agent, false)}
  ${section("Mandates", `<div class="grid">${own.map((m) => mandateCard(m)).join("")}</div>`)}
  ${section("Payments by this agent", paymentsTable([...(state.events?.paid ?? [])].filter((p) => agent.mandates.includes(p.mandate)).reverse()))}`;
}

export function mandatesView(): string {
  const action = isOwner() ? `<a class="btn" href="#/mandates/new">New mandate</a>` : "";
  return `${title("Mandates", action)}${permission()}
  ${state.mandates.length ? `<p class="note">Each landscape is drawn from the mandate's policy commitment. The traveller nears the gate as time runs out. The gate is open only while the mandate is active and the wallet is not paused.</p>` : ""}
  ${
    state.mandates.length
      ? `<div class="grid">${[...state.mandates].reverse().map((m) => mandateCard(m, true, 2)).join("")}</div>`
      : empty("No mandates yet", `Write a policy with <code>zkpay new-policy</code>, then create a mandate here with its commitment.`)
  }`;
}

export function mandateView(id: number): string {
  const m = state.mandates.find((x) => x.id === id);
  if (!m) return `${title("Mandate")}${empty(`No mandate #${id} in this wallet`, `<a href="#/mandates">Back to mandates</a>`)}`;
  const local = state.policies[id];
  const pays = (state.events?.paid ?? []).filter((p) => p.mandate === id).reverse();
  return `<a href="#/mandates">Mandates</a>${mandateCard(m, false)}
  <div class="card"><h2>Authority</h2><dl class="doc">
    <div><dt>Wallet owner</dt><dd>${mono(state.status!.owner)}</dd></div>
    <div><dt>Window</dt><dd>${when(m.valid_from)} to ${when(m.valid_until)}</dd></div>
    <div><dt>Asset contract</dt><dd>${contractLink(state.status!.token)}</dd></div>
    <div><dt>Policy commitment</dt><dd>${mono(toHex(m.commitment))}<small>The merchants, limits and task behind it stay with the owner.</small></dd></div>
    ${
      local
        ? `<div><dt>Budget</dt><dd>${formatAmount(local.budget)}<small>${formatAmount(local.budget - m.spent)} remaining</small></dd></div>
    <div><dt>Per payment</dt><dd>Up to ${formatAmount(local.limit)}</dd></div>
    <div><dt>Task</dt><dd>${esc(local.task)}</dd></div>
    <div><dt>Approved merchants</dt><dd>${local.merchants.map(mono).join("<br />")}<small>From your policy file, loaded in this browser only. Not checked against the commitment.</small></dd></div>`
        : `<div><dt>Budget and merchants</dt><dd>Private<label>Load your policy file<input id="policy-file" type="file" accept="application/json" /></label><small>Read in this browser only, never uploaded.</small></dd></div>`
    }
  </dl></div>
  ${
    isOwner() && m.status < 2
      ? `<div class="card"><h2>Owner controls</h2><div class="row">
      ${m.status === 0 ? `<button id="m-pause" type="button" class="ghost">Pause mandate</button>` : `<button id="m-resume" type="button">Resume mandate</button>`}
      <button id="m-complete" type="button" class="ghost">Mark task complete</button>
      <button id="m-revoke" type="button" class="danger">Revoke</button></div>
      <form id="m-window" class="row"><label>New end time<input id="m-until" type="datetime-local" required /></label><button type="submit" class="ghost">Change end time</button></form>
      <form id="m-policy" class="row"><label>New policy commitment<input id="m-commitment" placeholder="64 hex characters" required /></label><button type="submit" class="ghost">Replace policy</button></form>
    </div>`
      : permission()
  }
  ${section("Payments under this mandate", paymentsTable(pays, false))}`;
}

export function newMandateView(): string {
  if (!isOwner()) return `${title("New mandate")}${empty("Only the owner can create a mandate", state.ownerAddress ? "The connected account does not own this wallet." : "Sign in with the account that owns this wallet.")}`;
  return `<a href="#/mandates">Mandates</a>${title("New mandate")}
  <div class="card"><p>First write the private policy on your machine. It prints the commitment to paste below.</p>
  <p><code>zkpay new-policy --merchant G... --per-payment-limit 50000000 --budget 200000000 --task "label" --out mandates/name.json</code></p>
  <p class="note">The policy file stays with you and your prover.</p>
  <form id="create" class="stack">
    <label>Agent address<input id="c-agent" placeholder="G..." required /></label>
    <label>Policy commitment<input id="c-commitment" placeholder="64 hex characters" required /></label>
    <label>Starts<input id="c-from" type="datetime-local" required /></label>
    <label>Ends<input id="c-until" type="datetime-local" required /></label>
    <div class="row"><button type="submit">Review</button></div>
  </form></div>`;
}

export function activityView(): string {
  const all = [...(state.events?.paid ?? [])].reverse();
  const pays = state.paymentFilter ? all.filter((p) => String(p.mandate) === state.paymentFilter) : all;
  const tab = (id: "payments" | "changes", label: string) =>
    `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${state.tab === id}" tabindex="${state.tab === id ? 0 : -1}">${label}</button>`;
  const changes = state.events?.other.length
    ? `<div class="card"><ul class="changes">${[...state.events.other]
        .reverse()
        .map((e) => `<li>${esc(e.detail)}<span class="note">${when(e.at)}</span><span class="note">${txLink(e.tx)}</span></li>`)
        .join("")}</ul></div>`
    : empty("No changes in that range", "Owner actions on this wallet appear here once the ledger has them.");
  return `${title("Payments")}
  <p class="note">${rangeNote()}</p>
  <div class="tabs" role="tablist" aria-label="Activity">${tab("payments", "Payments")}${tab("changes", "Changes")}</div>
  <div role="tabpanel" id="panel-payments" aria-labelledby="tab-payments" ${state.tab === "payments" ? "" : "hidden"}>
    ${
      state.mandates.length > 1
        ? `<label class="filter">Mandate<select id="filter"><option value="">All mandates</option>${state.mandates
            .map((m) => `<option value="${m.id}" ${state.paymentFilter === String(m.id) ? "selected" : ""}>Mandate #${m.id}</option>`)
            .join("")}</select></label>`
        : ""
    }
    ${paymentsTable(pays)}
  </div>
  <div role="tabpanel" id="panel-changes" aria-labelledby="tab-changes" ${state.tab === "changes" ? "" : "hidden"}>${changes}</div>`;
}

/** One coin for each payment, oldest first. Its area is the amount. */
function coins(paid: Payment[]): string {
  const recent = paid.slice(-24);
  const most = Number(recent.reduce((t, p) => (p.amount > t ? p.amount : t), 1n));
  let x = 0;
  const row = recent
    .map((p) => {
      const r = Math.max(5, 26 * Math.sqrt(Number(p.amount) / most));
      x += r * 2 + 6;
      return coin(x - r - 3, 56 - r, r);
    })
    .join("");
  return `<figure class="coins"><svg viewBox="0 0 ${Math.ceil(x)} 58" width="${Math.ceil(x)}" height="58" aria-hidden="true">${row}</svg><figcaption class="note">One coin per payment, oldest first, sized by amount${paid.length > recent.length ? `. Last ${recent.length} of ${paid.length}` : ""}.</figcaption></figure>`;
}

export function analyticsView(): string {
  const paid = state.events?.paid ?? [];
  if (state.eventsError) return `${title("Spending")}${failure("Payments could not be read", state.eventsError, "retry")}`;
  if (!paid.length) return `${title("Spending")}${empty("No payments to total", `${rangeNote()} Totals appear after the agent pays.`)}`;
  const bars = (rows: { label: string; total: bigint; count: number }[]) =>
    `<ul class="bars">${rows
      .map(
        (r) => `<li><div class="card-head"><span>${r.label}</span><strong>${formatAmount(r.total)}</strong></div><span class="note">${plural(r.count, "payment")}</span><div class="bar" aria-hidden="true" style="width:${share(r.total, rows[0]!.total)}%"></div></li>`,
      )
      .join("")}</ul>`;
  return `${title("Spending")}
  <p class="note">${rangeNote()} These are not lifetime totals.</p>
  <div class="card total"><div><div class="note">Paid in this range</div><div class="amount">${formatAmount(paid.reduce((t, p) => t + p.amount, 0n))}</div></div>${coins(paid)}</div>
  <div class="grid wide">
    <div class="card"><h2>By merchant</h2>${bars(totalBy(paid, (p) => p.merchant).map((b) => ({ ...b, label: mono(b.key) })))}</div>
    <div class="card"><h2>By mandate</h2>${bars(totalBy(paid, (p) => String(p.mandate)).map((b) => ({ ...b, label: `<a href="#/mandates/${esc(b.key)}">Mandate #${esc(b.key)}</a>` })))}</div>
  </div>`;
}

export function alertsView(): string {
  const t = thresholds();
  const list = alerts();
  return `${title("Alerts")}
  <p class="note">Alerts only inform you. They never change a mandate or stop a payment. The contract does that.</p>
  ${
    state.eventsError
      ? failure("Events could not be read", state.eventsError, "retry")
      : list.length
        ? `<div class="card risk">${alertList(list)}</div>`
        : empty("Nothing to report", "No alerts in the range RPC still keeps.")
  }
  <div class="card"><h2>Refusals from your prover</h2>
  <form id="prover" class="row"><label>Prover address<input id="prover-url" value="http://127.0.0.1:4030" /></label><label>Admin token<input id="admin-token" type="password" autocomplete="off" /></label><button type="submit" class="ghost">Read refusals</button></form>
  <p class="note">The token is in <code>agent/owner.env</code>. It stays in this tab's memory.</p></div>
  <div class="card"><h2>Thresholds</h2>
  <form id="thresholds" class="row">
    <label>Payments in a burst<input id="t-count" inputmode="numeric" value="${t.burstCount}" /></label>
    <label>Within minutes<input id="t-minutes" inputmode="numeric" value="${t.burstMinutes}" /></label>
    <label>Alert above ${assetUnit()} (0 is off)<input id="t-large" inputmode="decimal" value="${t.largePayment ? formatUnits(t.largePayment) : "0"}" /></label>
    <button type="submit" class="ghost">Save in this browser</button>
  </form></div>`;
}

export function securityView(): string {
  const s = state.status!;
  const recovering = s.recovery_eta > 0n;
  return `${title("Security")}${permission()}
  <div class="card"><dl class="doc">
    <div><dt>Owner</dt><dd>${mono(s.owner)}${s.pending_owner ? `<small>Proposed new owner: ${mono(s.pending_owner)}</small>` : ""}</dd></div>
    <div><dt>Recovery address</dt><dd>${s.recovery ? `${mono(s.recovery)}<small>Delay ${Number(s.recovery_delay) / 60} minutes</small>` : "Not set"}
      ${recovering ? `<small class="attention">Recovery to ${mono(s.recovery_new_owner ?? "")} can finish after ${when(s.recovery_eta)}</small>` : ""}</dd></div>
    <div><dt>Verifier</dt><dd>${contractLink(s.verifier)}</dd></div>
    <div><dt>Asset contract</dt><dd>${contractLink(s.token)}</dd></div>
  </dl></div>
  ${s.pending_owner && s.pending_owner === state.ownerAddress ? `<div class="card risk"><h2>You were proposed as owner</h2><button id="accept-owner" type="button">Accept ownership</button></div>` : ""}
  ${
    isOwner()
      ? `<div class="card"><h2>Add money</h2>${addMoneyForm(false)}</div>
  <div class="card"><h2>Withdraw</h2><form id="withdraw" class="row"><label>Amount in ${assetUnit()}<input id="withdraw-amount" inputmode="decimal" required /></label><button type="submit">Withdraw to my wallet</button></form></div>
  <div class="card risk"><h2>Ownership and recovery</h2>
    ${recovering ? `<button id="cancel-recovery" type="button">Cancel recovery</button>` : ""}
    <form id="propose" class="row"><label>New owner address<input id="propose-owner" placeholder="G..." required /></label><button type="submit" class="ghost">Propose new owner</button></form>
    <form id="recovery" class="row"><label>Recovery address (empty to remove)<input id="recovery-address" placeholder="G..." /></label><label>Delay in minutes, 10 or more<input id="recovery-minutes" inputmode="numeric" /></label><button type="submit" class="ghost">Set recovery</button></form>
  </div>`
      : ""
  }`;
}

/** Sign in, then find or make the account's own wallet. Shown whenever no wallet is open. */
/**
 * The moving half of the sign in screen. Signed out, it plays the two demo
 * payments: a proof opens the gate for 0.1 XLM, and 6 XLM finds it shut. Once
 * someone is signed in the gate stands open. The motion is in styles/app.css.
 */
function gateArt(signedIn: boolean): string {
  const proof = (ground: (x: number) => number) => `<g class="token">${key(284, ground(290) - 112, 0.8)}</g>`;
  const rule = (name: string) => `<div><dt>${name}</dt><dd>Private</dd></div>`;
  return `<aside class="gate-art ${signedIn ? "in" : "play"}${state.still ? " still" : ""}" aria-label="How RUA works">
    <svg class="sands" viewBox="0 0 600 320" preserveAspectRatio="none" aria-hidden="true"><path d="M0 150C90 140 170 70 232 34 246 78 284 112 340 118 430 116 490 60 548 8 556 40 574 66 600 78V320H0Z"/></svg>
    <div class="gate-stage">
      <div class="gate-window">
        ${scene({ seed: "sign in", width: 440, height: 230, gate: signedIn ? "open" : "shut", gateAt: 0.66, walker: 1, prop: signedIn ? undefined : proof })}
        <dl>${rule("Approved shops")}${rule("Payment limit")}${rule("Total budget")}</dl>
      </div>
      <p class="gate-chip paid"><span class="badge ok">0.1 XLM paid</span>The proof passed</p>
      <p class="gate-chip refused"><span class="badge stop">6 XLM refused</span><span class="why">Over the private limit. No money moved.</span></p>
    </div>
    <h2>Your Rules Stay Private</h2>
    <p>Your agent pays only what your rules allow. The contract checks a proof before money moves, and never sees the rules.</p>
    ${signedIn ? "" : `<button id="still" type="button" class="icon-btn" aria-label="Pause animation" aria-pressed="${state.still}">${icon(state.still ? "play" : "pause")}</button>`}
  </aside>`;
}

export function gateView(): string {
  const account = state.ownerAddress;
  const card = (heading: string, body: string) => `<div class="gate">
    <a class="brand" href="#home">${mark()}RUA<span class="sr-only"> home</span></a>
    <div class="gate-form">
      <h1 tabindex="-1">${heading}</h1>
      ${body}
      ${account ? `<p class="note">Signed in as <span class="mono" title="${esc(account)}">${esc(short(account))}</span></p><button id="sign-out" type="button" class="ghost full">Sign out</button>` : ""}
    </div>
    <p class="gate-foot note"><span>Stellar testnet. Testnet keys. Setup-key contributors were not independent.</span><a href="${REPOSITORY}/tree/main/docs" rel="noreferrer">Docs</a></p>
    ${gateArt(Boolean(account))}
  </div>`;
  if (!account) {
    return card(
      "Sign in to RUA",
      `<p>Connect your Stellar wallet. It is your account, so there is no email and no password.</p>
      <button id="sign-in" type="button" class="full">${icon("wallet")}Connect wallet</button>
      <p class="or">or</p>
      <a class="btn ghost full" href="?wallet=${esc(DEMO_WALLET)}#/">Look at the public demo wallet</a>
      <p class="note">No wallet yet? Get <a href="https://varialwallet.com" target="_blank" rel="noreferrer">Varial</a>, which used to be called Freighter, and switch it to Testnet. Connecting only shares your address. It cannot move money.</p>`,
    );
  }
  if (state.finding === "none") {
    return card(
      "Create your RUA wallet",
      `<p>This account has no RUA wallet yet. Create one on Stellar testnet and you own it. Your agent pays from it, inside the rules you set.</p>
      <button id="create-wallet" type="button" class="full">Create my wallet</button>
      <p class="note">You sign once. The fee is paid in free test XLM, and a new account gets some first.</p>
      <details><summary>I already have a RUA wallet</summary><form id="open-wallet" class="row"><label>Wallet contract ID<input id="own-wallet-id" placeholder="C..." spellcheck="false" autocomplete="off" required /></label><button type="submit" class="ghost">Open</button></form></details>`,
    );
  }
  if (state.finding === "failed") return card("Could not look for your wallet", failure("Could not reach Stellar testnet", state.loadError, "find-again"));
  return card("Finding your wallet", `<div aria-busy="true"><div class="skeleton big"></div></div>`);
}

/** What to show before there is data: loading, or a failed read. */
export function pendingView(): string {
  if (state.loading) return `${title("Reading the wallet")}${skeleton("Reading the wallet from testnet")}`;
  return `${title("Wallet not read")}${failure("Could not read this wallet", state.loadError || "The wallet did not answer.", "retry")}`;
}
