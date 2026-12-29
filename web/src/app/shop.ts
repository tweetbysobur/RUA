/** The AI shopper's page: one conversation with the agent that runs in this browser. */
import { MAX_TASK, WEB_SHOP } from "@agent/web-shop-terms";
import { type Turn, pastChats } from "../agent/chats";
import { itemAt } from "../agent/shopper";
import type { Mandate } from "../chain";
import { FIXED_WALLET } from "../config";
import { badge, empty } from "../ui/components";
import { esc, formatAmount, when } from "../ui/format";
import { icon } from "../ui/icons";
import { hall, mascotHead, shrine, templeOn } from "../ui/mascot";
import { scene } from "../ui/scene";
import { mandateState } from "./logic";
import { canRunHere, isOwner, nowSec, shopMandate, state } from "./state";
import { title } from "./views";

const NAME = "AI shopper";
/** Each can be answered from what the demo shop sells. The last costs more than most limits allow. */
const EXAMPLES = ["What is the latest Stellar testnet ledger number?", "What does a Soroban transaction pay to get into a ledger?", "What does the full network report say?", "What is my latest mandate?"];

export const chatting = () => state.chat.turns.at(-1)?.busy === true;

export function shopView(arg?: string): string {
  if (!isOwner()) return visitor();
  const m = shopMandate(arg);
  if (!m) {
    return `${title(NAME)}${empty(
      arg ? `Mandate #${esc(arg)} has no agent in this browser` : "No agent runs in this browser yet",
      canRunHere() ? `Set its rules, sign once, and it can shop. <a href="#/mandates/new">Set the rules</a>` : "RUA's demo shop only takes payments from wallets made on this site.",
    )}`;
  }
  const turns = state.chat.turns;
  const tool = (id: string, name: string, picture: Parameters<typeof icon>[0], off = false) =>
    `<button id="${id}" type="button" class="plain small"${off ? " disabled" : ""}>${icon(picture)}<span class="label">${name}</span></button>`;
  return `<section class="chat${turns.length ? "" : " fresh"}" data-entity="mandate:${m.id}">
  <header><div class="chat-title"><h1 tabindex="-1">${NAME}</h1>${budget(m)}</div>
    <div class="chat-tools">${tool("open-shelf", "Price list", "shop")}${tool("open-chats", "Past chats", "history", chatting())}${turns.length ? tool("new-chat", "New chat", "plus", chatting()) : ""}</div></header>
  <div class="chat-body">${turns.length ? hall() : ""}<div id="thread" class="thread" tabindex="0" role="region" aria-label="Conversation">${turns.length ? `${shrine()}<div class="turns">${thread()}</div>` : welcome()}</div>
  ${turns.length ? `<div class="chat-foot">${composer()}</div>` : ""}</div>
  <p id="chat-said" class="sr-only" role="status"></p>
</section>${shelf()}${chatList()}`;
}

/** For someone reading a wallet that is not theirs. */
const visitor = () => `${title(NAME)}<section class="chat visitor"><div class="welcome">${art()}
  <div class="welcome-body"><h2>Only the owner's agent can shop here</h2>
  <p>In your own wallet, you ask your agent a question here. It reads the shop's price list, buys only what the answer needs, and pays inside your rules.</p>
  ${FIXED_WALLET ? "" : `<a class="btn" href="${location.pathname}#/">Open my own wallet</a>`}</div></div></section>`;

function budget(m: Mandate): string {
  const st = mandateState(m, nowSec());
  const rules = state.policies[m.id]!;
  const left = rules.budget - m.spent;
  const paused = state.status!.paused;
  return `<p class="note">${paused ? badge("stop", "Agent payments paused") : st.live ? "" : badge(st.tone, st.label)}<span><strong class="left">${formatAmount(left > 0n ? left : 0n)}</strong> left of ${formatAmount(rules.budget)}, up to ${formatAmount(rules.limit)} at once</span><a href="#/mandates/${m.id}" data-part="title">Mandate #${m.id}</a></p>`;
}

const art = () => scene({ seed: state.walletId, width: 1200, height: 230, prop: () => templeOn(600, 222) });

const welcome = () => `<div class="welcome">
  ${art()}
  <div class="welcome-body"><h2>What should your agent find out?</h2>
  <p>It reads the shop's price list, buys only what the answer needs, and pays from your wallet.</p>
  ${composer()}
  ${state.aiReady === false ? "" : `<ul class="examples">${EXAMPLES.map((q) => `<li><button type="button" data-ask="${esc(q)}">${esc(q)}${icon("chevron", 16)}</button></li>`).join("")}</ul>`}</div></div>`;

function composer(): string {
  if (state.aiReady === false) {
    return `<div class="no-ai"><p>This site has no AI model set up. You choose the item, and your agent buys it.</p><button id="pick" type="button"${chatting() ? " disabled" : ""}>Open the price list</button></div>`;
  }
  return `<form id="ai-task" class="composer"><label for="ai-text" class="sr-only">Ask your agent</label><textarea id="ai-text" rows="1" maxlength="${MAX_TASK}" placeholder="Ask about Stellar or your wallet" required>${esc(state.draft)}</textarea><button type="submit" class="send"${chatting() || !state.aiReady ? " disabled" : ""}>${icon("send")}<span class="sr-only">Send</span></button></form>
  <p class="safety">${icon("lock", 16)}The AI never sees your spending rules. Your wallet checks every payment against them.</p>`;
}

/** Every question so far, and what came of it. */
export const thread = () => state.chat.turns.map(turnHtml).join("");

function turnHtml(t: Turn): string {
  const answer = (t.answer ?? "").replaceAll("**", "").replaceAll(" \u2014 ", ", ");
  return `<article class="turn"><p class="asked">${esc(t.question)}</p><div class="reply">${mascotHead()}<div>
    ${answer ? `<p class="answer">${esc(answer)}</p>` : ""}
    ${t.purchases.length ? `<ul class="bought">${t.purchases.map(purchase).join("")}</ul>` : t.ai && answer ? `<p class="note">It bought nothing for this.</p>` : ""}
    ${t.ai ? "" : t.purchases.map((p) => (p.data === undefined ? "" : `<pre tabindex="0" aria-label="What the shop sent back">${esc(JSON.stringify(p.data, null, 2))}</pre>`)).join("")}
    ${t.busy ? `<p class="doing"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>${esc(t.step ?? "Starting")}</p>` : ""}
    ${t.error ? `<p class="failed">${esc(t.error)}</p>${t.ai && state.aiReady ? `<button type="button" class="ghost small" data-ask="${esc(t.question)}">Ask again</button>` : ""}` : ""}</div></div></article>`;
}

/** An item the agent tried to buy, and what happened to the money. */
function purchase(p: Turn["purchases"][number]): string {
  const item = itemAt(p.url);
  const name = item?.name ?? p.url;
  if (p.outcome === "bought") return `<li>${badge("ok", `${name} bought`)}<span class="note">${item ? `<strong>${formatAmount(item.price)}</strong> paid. ` : ""}<a href="#/receipt/${esc(p.detail)}">Check the receipt</a></span></li>`;
  return `<li>${badge("stop", p.outcome === "refused" ? `${name} refused` : `${name} not for sale`)}<span class="note">${p.outcome === "refused" ? `Your rules do not allow it: ${esc(p.detail)}. ` : ""}No money moved.</span></li>`;
}

const close = `<form method="dialog"><button class="ghost small">Close</button></form>`;

const shelf = () => `<dialog id="shelf" aria-labelledby="shelf-title"><div class="card-head"><h2 id="shelf-title">Price list</h2>${close}</div>
  <p class="note">Pick an item and your agent buys it.</p>
  <ul class="rows goods">${WEB_SHOP.items
    .map((i) => `<li><div><span>${esc(i.name)}<small class="note">${esc(i.about)}</small></span><strong>${formatAmount(i.price)}</strong><button type="button" class="small" data-buy="${esc(i.path)}" data-name="${esc(i.name)}"${chatting() ? " disabled" : ""}>Buy<span class="sr-only"> ${esc(i.name)}</span></button></div></li>`)
    .join("")}</ul></dialog>`;

function chatList(): string {
  const list = pastChats(state.walletId);
  return `<dialog id="chats" aria-labelledby="chats-title"><div class="card-head"><h2 id="chats-title">Past chats</h2>${close}</div>
  ${
    list.length
      ? `<p class="note">Saved in this browser only.</p><ul class="examples">${list.map((c) => `<li><button type="button" data-chat="${c.id}"><span>${esc(c.turns[0]?.question ?? "")}<small class="note">${when(BigInt(Math.floor(c.id / 1000)))}</small></span>${icon("chevron", 16)}</button></li>`).join("")}</ul><button id="forget-chats" type="button" class="danger small">Delete past chats</button>`
      : `<p class="note">No chats yet.</p>`
  }</dialog>`;
}
