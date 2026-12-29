/** Every dashboard screen, as HTML built from state. Reads only, no side effects. */
import { toHex } from "@agent/constants";
import { MAX_TASK, WEB_SHOP } from "@agent/web-shop-terms";
import type { Alert } from "../alerts";
import { EXPLORER, type EventScan, type Mandate } from "../chain";
import { badge, banner, empty, failure, panel, skeleton } from "../ui/components";
import { DEMO_WALLET, REPOSITORY } from "../config";
import { mark } from "../ui/brand";
import { assetUnit, esc, formatAmount, formatUnits, short, when } from "../ui/format";
import { icon } from "../ui/icons";
import { key, scene, traveller } from "../ui/scene";
import { type AgentSummary, agentsFrom, mandateState, share, totalBy, windowPassed } from "./logic";
import { itemAt } from "../agent/shopper";
import { type Run, alerts, canRunHere, isOwner, keptFor, nowSec, shopMandate, state, thresholds } from "./state";

type Payment = EventScan["paid"][number];

export const txLink = (hash: string) => `<a href="${EXPLORER}/tx/${esc(hash)}" target="_blank" rel="noreferrer" class="mono">${esc(hash)}</a>`;
const contractLink = (id: string) => `<a href="${EXPLORER}/contract/${esc(id)}" target="_blank" rel="noreferrer" class="mono">${esc(id)}</a>`;
const mono = (s: string) => `<span class="mono">${esc(s)}</span>`;
const title = (text: string, note = "", action = "") => `<div class="page-head"><div><h1 tabindex="-1">${esc(text)}</h1>${note ? `<p class="note">${note}</p>` : ""}</div>${action}</div>`;
/** Pages with several panels can fold them all at once. */
const FOLD_ALL = `<button id="fold-all" type="button" class="ghost small"></button>`;
const ENDED = ["Revoked", "Completed", "Expired"];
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

const mandateArt = (m: Mandate, width: number, height: number) =>
  scene({ seed: toHex(m.commitment), width, height, gate: mandateState(m, nowSec()).live && !state.status?.paused ? "open" : "shut", walker: windowPassed(m, nowSec()) });
const spent = (amount: bigint, payments: number | bigint) =>
  `<div><div class="amount small" data-part="amount">${formatAmount(amount)}</div><div class="note">spent in ${plural(payments, "payment")}</div></div>`;

/** One mandate as a panel. Ended ones start folded. */
function mandatePanel(m: Mandate): string {
  const st = mandateState(m, nowSec());
  return panel({
    id: `mandate-${m.id}`,
    entity: `mandate:${m.id}`,
    icon: "mandate",
    title: `Mandate #${m.id}`,
    aside: badge(st.tone, st.label),
    open: !ENDED.includes(st.label),
    body: `<div class="split-art">${mandateArt(m, 360, 150)}<div class="pad">${spent(m.spent, m.nonce)}
      <dl class="doc tight"><div><dt>Agent</dt><dd>${mono(m.agent)}</dd></div><div><dt>Ends</dt><dd>${when(m.valid_until)}</dd></div></dl>
      <a href="#/mandates/${m.id}">Open mandate #${m.id}</a></div></div>`,
  });
}

/** Mandates as joined rows, for places where they are not the subject of the page. */
const mandateRows = (list: Mandate[], agent = true) =>
  `<ul class="rows">${list
    .map((m) => {
      const st = mandateState(m, nowSec());
      return `<li data-entity="mandate:${m.id}"><div><a class="stretch" href="#/mandates/${m.id}" data-part="title">Mandate #${m.id}</a>${badge(st.tone, st.label)}<strong data-part="amount">${formatAmount(m.spent)}</strong></div>${agent ? `<div class="note"><span class="sr-only">Agent </span>${mono(m.agent)}</div>` : ""}<div class="note">${st.label === "Active" ? "Ends" : "End time"} ${when(m.valid_until)}</div></li>`;
    })
    .join("")}</ul>`;

/** One traveller for each mandate the agent can use now. */
function agentArt(a: AgentSummary, width: number): string {
  const people = (ground: (x: number) => number) =>
    Array.from({ length: Math.min(a.live, 6) }, (_, i) => width * 0.3 + i * 34).map((x) => traveller(x, ground(x) + 10, 38)).join("");
  return scene({ seed: a.address, width, height: 150, prop: people });
}
const agentState = (a: AgentSummary) => badge(a.live ? "ok" : "plain", `${a.live} of ${plural(a.mandates.length, "mandate")} active`);

function agentPanel(a: AgentSummary): string {
  return panel({
    id: `agent-${a.address}`,
    entity: `agent:${a.address}`,
    icon: "agent",
    title: `<span class="mono">${esc(a.address)}</span>`,
    aside: agentState(a),
    open: a.live > 0,
    body: `<div class="split-art">${agentArt(a, 360)}<div class="pad">${spent(a.spent, a.payments)}<a href="#/agents/${esc(a.address)}">Open this agent</a></div></div>`,
  });
}

/** The head of a detail page: the picture on one side, the figures on the other. */
const head = (entity: string, art: string, body: string) => `<div class="card head split-art" data-entity="${esc(entity)}">${art}<div class="pad">${body}</div></div>`;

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
  return `<div class="table-card"><table class="payments ${mandateColumn ? "" : "one-mandate"}" role="table"><thead role="rowgroup"><tr role="row">
    <th role="columnheader">Amount</th><th role="columnheader">Time</th><th role="columnheader">Merchant</th>${mandateColumn ? `<th role="columnheader">Mandate</th>` : ""}<th role="columnheader">Receipt</th></tr></thead><tbody role="rowgroup">
  ${pays
    .map(
      (p) => `<tr role="row" data-entity="payment:${esc(p.tx)}">
      <td role="cell" data-label="Amount"><strong data-part="amount">${formatAmount(p.amount)}</strong></td>
      <td role="cell" data-label="Time">${when(p.at)}</td>
      <td role="cell" class="wide" data-label="Merchant">${mono(p.merchant)}</td>
      ${mandateColumn ? `<td role="cell" data-label="Mandate"><a href="#/mandates/${p.mandate}">#${p.mandate}</a></td>` : ""}
      <td role="cell" data-label="Receipt"><a href="#/receipt/${esc(p.tx)}" data-part="title">Check<span class="sr-only"> the receipt for ${formatAmount(p.amount)}, ${when(p.at)}</span></a></td></tr>`,
    )
    .join("")}</tbody></table></div>`;
}

export function alertList(list: Alert[]): string {
  return `<ul class="alerts">${list
    .map(
      (a) => `<li><div><strong>${esc(a.title)}</strong>${a.detail ? `<div>${esc(a.detail)}</div>` : ""}</div>
      <span class="note">${when(a.at)}${a.mandate ? ` · <a href="#/mandates/${a.mandate}">Open mandate #${a.mandate}</a>` : ""}</span></li>`,
    )
    .join("")}</ul>`;
}

// ----- Screens -----

const addMoneyForm = (first: boolean) =>
  `<form id="add-money" class="row"><label>Amount to add, in ${assetUnit()}<input id="add-amount" inputmode="decimal" ${first ? `value="10"` : ""} required /></label><button type="submit" class="${first ? "" : "ghost"}">Add money</button></form>`;

/** For a new wallet: what is left before an agent can pay from it. */
function firstSteps(funded: boolean): string {
  return panel({
    id: "first-steps",
    icon: "steps",
    title: "Two steps before your agent can pay",
    body: `<ol class="first-steps pad">
    <li><h3>Add money ${funded ? badge("ok", "Done") : ""}</h3>${funded ? "" : `<p class="note">It moves from your account into this wallet, on Stellar testnet.</p>${addMoneyForm(true)}`}</li>
    <li><h3>Set its rules and start your agent</h3><p class="note">Choose how much it may spend. Your agent and your rules stay in this browser.</p><a class="btn${funded ? "" : " ghost"}" href="#/mandates/new">Set the rules</a></li>
  </ol>`,
  });
}

export function overviewView(): string {
  const s = state.status!;
  const top = alerts().filter((a) => a.level === "action").slice(0, 3);
  const live = state.mandates.filter((m) => !ENDED.includes(mandateState(m, nowSec()).label));
  const recent = [...(state.events?.paid ?? [])].reverse().slice(0, 5);
  const isNew = isOwner() && !state.mandates.length;
  return `${title("Overview", "", FOLD_ALL)}
  ${s.recovery_eta > 0n ? banner("stop", `A recovery to ${mono(s.recovery_new_owner ?? "")} can finish after ${when(s.recovery_eta)}. <a href="#/security">Review it</a>`) : ""}
  ${top.length ? panel({ id: "look", icon: "bell", title: "Needs a look", body: alertList(top), link: `<a href="#/alerts">All alerts</a>` }) : ""}
  <div class="${isNew ? "stacked" : "pair"}">
  ${panel({
    id: "balance",
    icon: "wallet",
    title: "Wallet balance",
    aside: s.paused ? badge("stop", "Agent payments paused") : badge("ok", "Agent payments allowed"),
    body: `<div class="split-art">${scene({ seed: state.walletId, width: 360, height: 150, gate: s.paused ? "shut" : "open", gateAt: 0.62 })}<div class="pad balance">
    <div class="amount">${formatAmount(s.balance)}</div>
    ${isOwner() && (state.mandates.length || s.balance > 0n) ? addMoneyForm(false) : ""}
    ${isOwner() ? `<button id="toggle-pause" type="button" class="${s.paused ? "" : "ghost"}">${s.paused ? "Resume agent payments" : "Pause all agent payments"}</button>` : ""}
    ${s.pending_owner && s.pending_owner === state.ownerAddress ? `<button id="accept-owner" type="button">Accept ownership</button>` : ""}
    ${permission()}</div></div>`,
  })}
  ${
    isNew
      ? firstSteps(s.balance > 0n)
      : panel({
          id: "open-mandates",
          icon: "mandate",
          title: "Open mandates",
          link: `<a href="#/mandates">All mandates</a>`,
          body: live.length ? mandateRows(live.slice(-3).reverse()) : empty("No open mandates", "Every mandate has ended, or none was created."),
        })
  }
  </div>
  ${isNew ? "" : panel({ id: "recent", icon: "receipt", title: "Recent payments", link: `<a href="#/activity">All payments</a>`, body: paymentsTable(recent) })}`;
}

export function agentsView(): string {
  const list = agentsFrom(state.mandates, nowSec());
  return `${title("Agents", "An agent here is an address that holds at least one mandate from this wallet.", list.length > 1 ? FOLD_ALL : "")}
  ${list.length ? list.map(agentPanel).join("") : empty("No agents yet", `Create a mandate for an agent address. <a href="#/mandates/new">New mandate</a>`)}`;
}

export function agentView(address: string): string {
  const agent = agentsFrom(state.mandates, nowSec()).find((a) => a.address === address);
  if (!agent) return `${title("Agent")}${empty("No mandate for this agent", `<a href="#/agents">Back to agents</a>`)}`;
  const own = state.mandates.filter((m) => m.agent === address).reverse();
  return `<a href="#/agents">Agents</a>${head(
    `agent:${address}`,
    agentArt(agent, 480),
    `<div class="card-head"><h1 data-part="title" class="address" tabindex="-1"><span class="sr-only">Agent </span>${mono(address)}</h1></div>${spent(agent.spent, agent.payments)}${agentState(agent)}`,
  )}
  ${panel({ id: "agent-mandates", icon: "mandate", title: "Mandates", body: mandateRows(own, false) })}
  ${panel({ id: "agent-payments", icon: "receipt", title: "Payments by this agent", body: paymentsTable([...(state.events?.paid ?? [])].filter((p) => agent.mandates.includes(p.mandate)).reverse(), own.length > 1) })}`;
}

export function mandatesView(): string {
  const list = [...state.mandates].reverse();
  const actions = `<div class="row">${list.length > 1 ? FOLD_ALL : ""}${isOwner() ? `<a class="btn small" href="#/mandates/new">New mandate</a>` : ""}</div>`;
  return `${title("Mandates", list.length ? "The gate is open only while the mandate is active and the wallet is not paused. The traveller nears it as time runs out." : "", actions)}
  ${list.length ? list.map(mandatePanel).join("") : empty("No mandates yet", `A mandate lets one agent pay, within your rules. ${isOwner() ? `<a href="#/mandates/new">Start an agent</a>` : ""}`)}`;
}

export function mandateView(id: number): string {
  const m = state.mandates.find((x) => x.id === id);
  if (!m) return `${title("Mandate")}${empty(`No mandate #${id} in this wallet`, `<a href="#/mandates">Back to mandates</a>`)}`;
  const st = mandateState(m, nowSec());
  const local = state.policies[id];
  const pays = (state.events?.paid ?? []).filter((p) => p.mandate === id).reverse();
  return `<a href="#/mandates">Mandates</a>${head(
    `mandate:${id}`,
    mandateArt(m, 480, 170),
    `<div class="card-head"><h1 data-part="title" tabindex="-1">Mandate #${id}</h1>${badge(st.tone, st.label)}</div>${spent(m.spent, m.nonce)}
    <dl class="doc tight"><div><dt>Agent</dt><dd><a class="mono" href="#/agents/${esc(m.agent)}">${esc(m.agent)}</a></dd></div>
    <div><dt>Window</dt><dd>${when(m.valid_from)} to ${when(m.valid_until)}</dd></div></dl>
    ${isOwner() && m.status < 2 && keptFor(m) ? `<a class="btn" href="#/shop/${id}">Send this agent shopping</a>` : ""}`,
  )}
  ${
    isOwner() && m.status < 2
      ? panel({
          id: "controls",
          icon: "settings",
          title: "Owner controls",
          body: `<div class="pad row">
      ${m.status === 0 ? `<button id="m-pause" type="button" class="ghost">Pause mandate</button>` : `<button id="m-resume" type="button">Resume mandate</button>`}
      <button id="m-complete" type="button" class="ghost">Mark task complete</button>
      <button id="m-revoke" type="button" class="danger">Revoke</button></div>
      <div class="cells"><form id="m-window" class="row"><label>New end time<input id="m-until" type="datetime-local" required /></label><button type="submit" class="ghost">Change end time</button></form>
      <form id="m-policy" class="row"><label>New policy commitment<input id="m-commitment" placeholder="64 hex characters" required /></label><button type="submit" class="ghost">Replace policy</button></form></div>`,
        })
      : permission()
  }
  ${panel({
    id: "rules",
    icon: "lock",
    title: "Private rules",
    body: `<dl class="doc pad">
    <div><dt>Policy commitment</dt><dd>${mono(toHex(m.commitment))}<small>All the ledger holds. The shops, limits and task behind it stay with the owner.</small></dd></div>
    ${
      local
        ? `<div><dt>Budget</dt><dd>${formatAmount(local.budget)}<small>${formatAmount(local.budget - m.spent)} remaining</small></dd></div>
    <div><dt>Per payment</dt><dd>Up to ${formatAmount(local.limit)}</dd></div>
    <div><dt>Task</dt><dd>${esc(local.task)}</dd></div>
    <div><dt>Approved merchants</dt><dd>${local.merchants.map(mono).join("<br />")}${local.kept ? "" : "<small>From your policy file, loaded in this browser only. Not checked against the commitment.</small>"}</dd></div>
    ${local.kept ? `<div><dt>Where they are</dt><dd>Only in this browser<small>Save a copy to use them with your own prover.</small><button id="save-rules" type="button" class="ghost small">Save my rules</button></dd></div>` : ""}`
        : `<div><dt>Budget and merchants</dt><dd><label>Load your policy file to see them<input id="policy-file" type="file" accept="application/json" /></label><small>Read in this browser only, never uploaded.</small></dd></div>`
    }
  </dl>`,
  })}
  ${panel({ id: "mandate-payments", icon: "receipt", title: "Payments under this mandate", body: paymentsTable(pays, false) })}`;
}

const AI_TASK = "What is the latest Stellar testnet ledger number, what is the median Soroban inclusion fee, and what does the full network report say?";

/** The page where an agent that runs in this browser shops, by itself or with an AI model. */
export function shopView(arg?: string): string {
  const name = "AI shopper";
  if (!isOwner()) return `${title(name)}${empty("Only the owner's agent can shop here", state.ownerAddress ? "The connected account does not own this wallet." : "Sign in with the account that owns this wallet.")}`;
  const m = shopMandate(arg);
  if (!m) {
    return `${title(name)}${empty(
      arg ? `Mandate #${esc(arg)} has no agent in this browser` : "No agent runs in this browser yet",
      canRunHere() ? `Set its rules, sign once, and it can shop. <a href="#/mandates/new">Set the rules</a>` : "RUA's demo shop only takes payments from wallets made on this site.",
    )}`;
  }
  const st = mandateState(m, nowSec());
  const live = st.live && !state.status!.paused;
  const rules = state.policies[m.id]!;
  const busy = state.run?.busy ? " disabled" : "";
  const left = rules.budget - m.spent;
  return `${head(
    `mandate:${m.id}`,
    mandateArt(m, 480, 170),
    `<div class="card-head"><h1 tabindex="-1">${name}</h1>${live ? badge("ok", "Ready to pay") : state.status!.paused ? badge("stop", "Agent payments paused") : badge(st.tone, st.label)}</div>
    <div><div class="amount small" data-part="amount">${formatAmount(left > 0n ? left : 0n)}</div><div class="note">left of ${formatAmount(rules.budget)}, up to ${formatAmount(rules.limit)} at once</div></div>
    <a href="#/mandates/${m.id}" data-part="title">Mandate #${m.id}</a>`,
  )}
  <div class="pair shopping">
  ${panel({
    id: "ask",
    icon: "agent",
    title: "Ask the AI",
    body: `<div id="ask" class="pad">${
      state.aiReady === false
        ? `<p class="note">This site has no AI model set up. You can still send your agent to buy each item yourself.</p>`
        : `<form id="ai-task"><label>What do you want to know?<textarea id="ai-text" rows="4" maxlength="${MAX_TASK}" required>${esc(state.run?.ai?.task ?? AI_TASK)}</textarea></label>
    <p class="note">The AI picks what to buy. It sees your question, the prices and what it bought, never your rules.</p>
    <button type="submit"${busy || (state.aiReady ? "" : " disabled")}>Send the AI shopping</button></form>`
    }</div>`,
  })}
  ${panel({
    id: "goods",
    icon: "shop",
    title: "Or buy one item yourself",
    body: `<ul class="rows goods">${WEB_SHOP.items
      .map((i) => `<li><div><span>${esc(i.name)}<small class="note">${esc(i.about)}</small></span><strong>${formatAmount(i.price)}</strong><button type="button" class="ghost small" data-buy="${esc(i.path)}" data-name="${esc(i.name)}"${busy}>Buy<span class="sr-only"> ${esc(i.name)}</span></button></div></li>`)
      .join("")}</ul>`,
  })}
  </div>
  <div id="run" class="card" role="status">${runResult(m.id)}</div>`;
}

/** Each item the AI tried to buy, and what happened to the money. */
function tried(ai: NonNullable<Run["ai"]>): string {
  const rows = (ai.purchases ?? []).map((p) => {
    const item = itemAt(p.url);
    const name = item?.name ?? p.url;
    if (p.outcome === "bought") return `<li>${badge("ok", `${name} bought`)}<span class="note">${item ? `${formatAmount(item.price)} paid. ` : ""}<a href="#/receipt/${esc(p.detail)}">Check the receipt</a></span></li>`;
    return `<li>${badge("stop", p.outcome === "refused" ? `${name} refused` : `${name} not for sale`)}<span class="note">${p.outcome === "refused" ? `Your rules do not allow it: ${esc(p.detail)}. ` : ""}No money moved.</span></li>`;
  });
  return rows.length ? `<ul class="bought">${rows.join("")}</ul>` : "";
}
const aiResult = (ai: NonNullable<Run["ai"]>) =>
  `<div class="pad"><h2>What the AI did</h2>${tried(ai) || `<p class="note">It bought nothing.</p>`}<h2>What it says</h2><p class="answer">${esc((ai.answer ?? "").replaceAll("**", "").replaceAll(" \u2014 ", ", "))}</p></div>`;

/** What the agent is doing, or how its last purchase ended. */
export function runResult(mandate: number): string {
  const r = state.run;
  if (!r || r.mandate !== mandate) return "";
  const line = (tone: "ok" | "stop" | "plain", label: string, body: string) => `<div class="pad">${badge(tone, label)}${body}</div>`;
  if (r.busy) return line("plain", r.ai ? "The AI is shopping" : r.item, `<p>${esc(r.step)}...</p>${r.ai ? tried(r.ai) : ""}`);
  if (r.refused) return line("stop", `${r.item} refused`, `<p>Your rules do not allow it: ${esc(r.refused)}. No transaction was sent and no money moved.</p>`);
  if (r.error) return line("stop", r.ai ? "The AI stopped" : `${r.item} not bought`, `<p>${esc(r.error)}</p>${r.ai ? tried(r.ai) : ""}`);
  if (r.ai) return aiResult(r.ai);
  if (!r.bought) return "";
  return line("ok", `${r.item} bought`, `<p><a href="#/receipt/${esc(r.bought.tx)}">Check the receipt</a></p><p class="note">What the shop sent back:</p><pre>${esc(JSON.stringify(r.bought.item, null, 2))}</pre>`);
}

export function newMandateView(): string {
  if (!isOwner()) return `${title("New mandate")}${empty("Only the owner can create a mandate", state.ownerAddress ? "The connected account does not own this wallet." : "Sign in with the account that owns this wallet.")}`;
  const here = canRunHere();
  return `<a href="#/mandates">Mandates</a>${title("New mandate")}
  ${
    here
      ? panel({
          id: "start-agent",
          icon: "agent",
          title: "Set the rules and start an agent",
          body: `<form id="start" class="fields pad">
    <label>Most it may pay at once, in ${assetUnit()}<input id="s-limit" inputmode="decimal" value="1" required /></label>
    <label>Most it may spend in total, in ${assetUnit()}<input id="s-budget" inputmode="decimal" value="5" required /></label>
    <label>What it is for<input id="s-task" value="Network data" maxlength="80" required /></label>
    <label>Ends after, in days (1 to 7)<input id="s-days" type="number" min="1" max="7" value="7" required /></label>
    <dl class="doc tight"><div><dt>Shop</dt><dd>RUA's demo shop, and no other<small class="mono">${esc(WEB_SHOP.payTo)}</small></dd></div></dl>
    <p class="note">These rules and the agent's key are saved in this browser. The ledger gets only a code made from them. If you clear this browser, the agent is lost but your money is not.</p>
    <div class="row"><button type="submit">Start my agent</button></div>
  </form>`,
        })
      : ""
  }
  ${panel({
    id: here ? "own-agent" : "create-mandate",
    icon: "mandate",
    title: here ? "Use an agent on your own computer" : "Give your agent a mandate",
    open: !here,
    body: `<div class="pad"><p class="note">Write the rules with <code>zkpay new-policy</code>, then paste the commitment it prints. <a href="${REPOSITORY}/blob/main/docs/your-own-agent.md#use-the-wallet-you-made-on-the-website" target="_blank" rel="noreferrer">Follow the guide</a></p></div>
    <form id="create" class="fields pad">
    <label>Agent address<input id="c-agent" placeholder="G..." required /></label>
    <label>Policy commitment<input id="c-commitment" placeholder="64 hex characters" required /></label>
    <label>Starts<input id="c-from" type="datetime-local" required /></label>
    <label>Ends<input id="c-until" type="datetime-local" required /></label>
    <div class="row"><button type="submit">Review</button></div>
  </form>`,
  })}`;
}

export function activityView(): string {
  const all = [...(state.events?.paid ?? [])].reverse();
  const pays = state.paymentFilter ? all.filter((p) => String(p.mandate) === state.paymentFilter) : all;
  const tab = (id: "payments" | "changes", label: string) =>
    `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${state.tab === id}" tabindex="${state.tab === id ? 0 : -1}">${label}</button>`;
  const changes = state.events?.other.length
    ? `<ul class="changes">${[...state.events.other]
        .reverse()
        .map((e) => `<li>${esc(e.detail)}<span class="note">${when(e.at)}</span><span class="note tx">${txLink(e.tx)}</span></li>`)
        .join("")}</ul>`
    : empty("No changes in that range", "Owner actions on this wallet appear here once the ledger has them.");
  const filter =
    state.mandates.length > 1
      ? `<label class="filter" ${state.tab === "changes" ? "hidden" : ""}><span class="sr-only">Mandate</span><select id="filter"><option value="">All mandates</option>${state.mandates
          .map((m) => `<option value="${m.id}" ${state.paymentFilter === String(m.id) ? "selected" : ""}>Mandate #${m.id}</option>`)
          .join("")}</select></label>`
      : "";
  return `${title("Payments", rangeNote())}
  <div class="panel">
  <div class="panel-bar"><div class="tabs" role="tablist" aria-label="Activity">${tab("payments", "Payments")}${tab("changes", "Changes")}</div>${filter}</div>
  <div role="tabpanel" id="panel-payments" aria-labelledby="tab-payments" ${state.tab === "payments" ? "" : "hidden"}>${paymentsTable(pays)}</div>
  <div role="tabpanel" id="panel-changes" aria-labelledby="tab-changes" ${state.tab === "changes" ? "" : "hidden"}>${changes}</div>
  </div>`;
}

const DAY = 86_400;
const dayOf = (unix: number) => new Date(unix * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** One column for each day the public servers still keep. A busy day makes each block stand for more payments. */
function dayChart(paid: Payment[]): { html: string; perBlock: number } {
  const now = Number(nowSec());
  const start = Math.min(now - 6 * DAY, ...paid.map((p) => Number(p.at)));
  const days = new Map<string, Payment[]>();
  for (let t = start; t < now; t += DAY) days.set(dayOf(t), []);
  days.set(dayOf(now), []);
  for (const p of paid) days.set(dayOf(Number(p.at)), [...(days.get(dayOf(Number(p.at))) ?? []), p]);
  const ROWS = 8;
  const perBlock = Math.ceil(Math.max(...[...days.values()].map((l) => l.length)) / ROWS) || 1;
  const html = `<ul class="days" aria-label="Payments by day">${[...days]
    .map(([day, list]) => {
      const total = formatAmount(list.reduce((t, p) => t + p.amount, 0n));
      const filled = Math.ceil(list.length / perBlock);
      return `<li><span class="blocks" aria-hidden="true">${Array.from({ length: ROWS }, (_, i) => `<i${ROWS - i <= filled ? ` class="on"` : ""}></i>`).join("")}</span><span class="sr-only">${plural(list.length, "payment")}, ${total}</span><span class="note">${day}</span></li>`;
    })
    .join("")}</ul>`;
  return { html, perBlock };
}

export function analyticsView(): string {
  const paid = state.events?.paid ?? [];
  if (state.eventsError) return `${title("Spending")}${failure("Payments could not be read", state.eventsError, "retry")}`;
  if (!paid.length) return `${title("Spending")}${empty("No payments to total", `${rangeNote()} Totals appear after the agent pays.`)}`;
  const total = paid.reduce((t, p) => t + p.amount, 0n);
  const chart = dayChart(paid);
  const bars = (rows: { label: string; total: bigint; count: number }[]) =>
    `<ul class="bars">${rows
      .map(
        (r) => `<li><div class="card-head"><span>${r.label}</span></div><div class="ticks" aria-hidden="true" style="--share:${share(r.total, total)}%"></div><div class="card-head"><span class="note">${plural(r.count, "payment")}, ${share(r.total, total)}% of the total</span><strong>${formatAmount(r.total)}</strong></div></li>`,
      )
      .join("")}</ul>`;
  return `${title("Spending", `${rangeNote()} These are not lifetime totals.`, FOLD_ALL)}
  ${panel({
    id: "paid",
    icon: "chart",
    title: "Paid by day",
    body: `<div class="total"><div class="pad"><div class="amount">${formatAmount(total)}</div><div class="note">One block is ${chart.perBlock === 1 ? "one payment" : `up to ${chart.perBlock} payments`}.</div></div>${chart.html}</div>`,
  })}
  <div class="pair">
    ${panel({ id: "by-merchant", icon: "shop", title: "By merchant", body: bars(totalBy(paid, (p) => p.merchant).map((b) => ({ ...b, label: mono(b.key) }))) })}
    ${panel({ id: "by-mandate", icon: "mandate", title: "By mandate", body: bars(totalBy(paid, (p) => String(p.mandate)).map((b) => ({ ...b, label: `<a href="#/mandates/${esc(b.key)}">Mandate #${esc(b.key)}</a>` }))) })}
  </div>`;
}

export function alertsView(): string {
  const t = thresholds();
  const list = alerts();
  const action = list.filter((a) => a.level === "action");
  const info = list.filter((a) => a.level !== "action");
  return `${title("Alerts", "Alerts only inform you. They never change a mandate or stop a payment. The contract does that.", FOLD_ALL)}
  ${
    state.eventsError
      ? failure("Events could not be read", state.eventsError, "retry")
      : `${panel({ id: "action", icon: "warn", title: "Needs action", aside: action.length ? `${action.length}` : "", body: action.length ? alertList(action) : `<p class="pad note">Nothing, in the range public RPC still keeps.</p>` })}
  ${info.length ? panel({ id: "info", icon: "bell", title: "For your information", aside: `${info.length}`, body: alertList(info) }) : ""}`
  }
  ${panel({
    id: "refusals",
    icon: "shield",
    title: "Refusals from your prover",
    body: `<div class="pad"><form id="prover" class="row"><label>Prover address<input id="prover-url" value="http://127.0.0.1:4030" /></label><label>Admin token<input id="admin-token" type="password" autocomplete="off" /></label><button type="submit" class="ghost">Read refusals</button></form>
  <p class="note">The token is in <code>agent/owner.env</code>. It stays in this tab's memory.</p></div>`,
  })}
  ${panel({
    id: "alert-rules",
    icon: "settings",
    title: "When to warn me",
    open: false,
    body: `<form id="thresholds" class="row pad">
    <label>Payments in a burst<input id="t-count" inputmode="numeric" value="${t.burstCount}" /></label>
    <label>Within minutes<input id="t-minutes" inputmode="numeric" value="${t.burstMinutes}" /></label>
    <label>Alert above ${assetUnit()} (0 is off)<input id="t-large" inputmode="decimal" value="${t.largePayment ? formatUnits(t.largePayment) : "0"}" /></label>
    <button type="submit" class="ghost">Save in this browser</button>
  </form>`,
  })}`;
}

export function securityView(): string {
  const s = state.status!;
  const recovering = s.recovery_eta > 0n;
  return `${title("Security", "", isOwner() ? FOLD_ALL : "")}${permission()}
  ${s.pending_owner && s.pending_owner === state.ownerAddress ? panel({ id: "accept", icon: "warn", title: "You were proposed as owner", body: `<div class="pad"><button id="accept-owner" type="button">Accept ownership</button></div>` }) : ""}
  ${panel({
    id: "who",
    icon: "shield",
    title: "Who and what controls this wallet",
    body: `<dl class="doc pad">
    <div><dt>Owner</dt><dd>${mono(s.owner)}${s.pending_owner ? `<small>Proposed new owner: ${mono(s.pending_owner)}</small>` : ""}</dd></div>
    <div><dt>Recovery address</dt><dd>${s.recovery ? `${mono(s.recovery)}<small>Delay ${Number(s.recovery_delay) / 60} minutes</small>` : "Not set"}
      ${recovering ? `<small class="attention">Recovery to ${mono(s.recovery_new_owner ?? "")} can finish after ${when(s.recovery_eta)}</small>` : ""}</dd></div>
    <div><dt>Verifier</dt><dd>${contractLink(s.verifier)}</dd></div>
    <div><dt>Asset contract</dt><dd>${contractLink(s.token)}</dd></div>
  </dl>`,
  })}
  ${
    isOwner()
      ? `${panel({
          id: "money",
          icon: "wallet",
          title: "Add or withdraw money",
          body: `<div class="cells">${addMoneyForm(false)}<form id="withdraw" class="row"><label>Amount to withdraw, in ${assetUnit()}<input id="withdraw-amount" inputmode="decimal" required /></label><button type="submit">Withdraw to my wallet</button></form></div>`,
        })}
  ${panel({
    id: "ownership",
    icon: "key",
    title: "Change the owner or recovery",
    open: recovering,
    body: `${recovering ? `<div class="pad"><button id="cancel-recovery" type="button">Cancel recovery</button></div>` : ""}
    <div class="cells"><form id="propose" class="row"><label>New owner address<input id="propose-owner" placeholder="G..." required /></label><button type="submit" class="ghost">Propose new owner</button></form>
    <form id="recovery" class="row"><label>Recovery address (empty to remove)<input id="recovery-address" placeholder="G..." /></label><label>Delay in minutes, 10 or more<input id="recovery-minutes" inputmode="numeric" /></label><button type="submit" class="ghost">Set recovery</button></form></div>`,
  })}`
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
      <p class="note">You sign once. The fee is paid in testnet XLM, and a new account gets some free first.</p>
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
