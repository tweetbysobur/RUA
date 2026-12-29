/** What the AI shopper's page does: ask, buy by hand, and open past chats. */
import { type Turn, earlier, forgetChats, keepChat, pastChats, reopened } from "../agent/chats";
import { buy } from "../agent/run";
import { addressOf, aiReady, itemAt, shopFor } from "../agent/shopper";
import type { Hooks } from "./actions";
import { walletRecord } from "./record";
import { chatting, thread } from "./shop";
import { emptyChat, keptFor, nowSec, shopMandate, state } from "./state";

let askedAi = false;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

export function wireShop(hooks: Hooks, arg?: string) {
  const mandate = shopMandate(arg);
  const agent = mandate && keptFor(mandate);
  if (!mandate || !agent || !$("thread")) return;
  if (!askedAi) {
    // Asked once per visit, and only when there is an agent it could drive.
    askedAi = true;
    void aiReady().then((ready) => {
      state.aiReady = ready;
      if ($("thread")) hooks.render();
    });
  }
  const box = $<HTMLTextAreaElement>("ai-text");
  const toEnd = () => state.chat.turns.length && $("thread")!.scrollTo(0, $("thread")!.scrollHeight);
  const fit = () => {
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  };
  fit();
  toEnd();

  /** Runs one job at a time and keeps the conversation up to date. */
  const start = async (question: string, ai: boolean, job: (turn: Turn, step: (text: string) => void) => Promise<void>) => {
    if (chatting()) return;
    const wallet = state.walletId;
    const chat = state.chat;
    const turn: Turn = { question, ai, busy: true, step: "Starting", purchases: [] };
    chat.turns.push(turn);
    const draw = () => {
      keepChat(wallet, chat);
      // The person may have moved to another page, chat or wallet meanwhile.
      const turns = document.querySelector("#thread .turns");
      if (state.chat !== chat || !turns) return;
      turns.innerHTML = thread();
      wireAsk();
      $("thread")!.scrollTo(0, $("thread")!.scrollHeight);
      $("chat-said")!.textContent = turn.busy ? turn.step! : (document.querySelector<HTMLElement>(".turn:last-child .reply")?.innerText ?? "");
    };
    hooks.render();
    draw();
    try {
      await job(turn, (step) => {
        turn.step = step;
        draw();
      });
    } catch (err) {
      turn.error = (err as Error).message;
    }
    turn.busy = false;
    keepChat(wallet, chat);
    if (state.walletId !== wallet) return;
    if ($("thread") && state.chat === chat) {
      hooks.render();
      draw();
    }
    // After an error a payment may still have gone through, so read the wallet again.
    if (turn.error || turn.purchases.some((p) => p.outcome === "bought")) await hooks.load();
  };

  document.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((button) => {
    button.onclick = () => {
      const { buy: path, name } = button.dataset as { buy: string; name: string };
      $<HTMLDialogElement>("shelf")!.close();
      void start(`Buy ${name}`, false, async (turn, step) => {
        const result = await buy(state.walletId, mandate.id, agent, path, step);
        const url = addressOf(path);
        if ("refused" in result) turn.purchases.push({ url, outcome: "refused", detail: result.refused });
        else turn.purchases.push({ url, outcome: "bought", detail: result.tx, data: result.item });
      });
    };
  });

  /** Puts a ready question in the box, so the person can change it before it costs anything. */
  function wireAsk() {
    document.querySelectorAll<HTMLButtonElement>("[data-ask]").forEach((b) => {
      b.onclick = () => {
        if (!box) return;
        box.value = state.draft = b.dataset.ask!;
        fit();
        box.focus();
      };
    });
  }
  wireAsk();

  const form = $<HTMLFormElement>("ai-task");
  if (form && box) {
    box.oninput = () => {
      state.draft = box.value;
      fit();
    };
    box.onkeydown = (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      if (!chatting() && state.aiReady) form.requestSubmit();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const question = box.value.trim();
      if (!question || chatting()) return;
      const before = earlier(state.chat.turns, (url) => itemAt(url)?.name ?? "");
      state.draft = "";
      void start(question, true, async (turn, step) => {
        const result = await shopFor(state.walletId, mandate.id, agent, question, step, (p) => turn.purchases.push(p), walletRecord(state.status!, state.mandates, state.events?.paid ?? [], nowSec()), before);
        turn.answer = result.answer;
      });
      // The page was drawn again, with a new box.
      if (matchMedia("(hover: hover)").matches) $("ai-text")?.focus();
    };
  }

  const open = (button: string, dialog: string) => $(button)?.addEventListener("click", () => $<HTMLDialogElement>(dialog)!.showModal());
  open("open-shelf", "shelf");
  open("pick", "shelf");
  open("open-chats", "chats");
  $("new-chat")?.addEventListener("click", () => {
    state.chat = emptyChat();
    state.draft = "";
    hooks.render();
    $("ai-text")?.focus();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-chat]").forEach((b) => {
    b.onclick = () => {
      const chat = pastChats(state.walletId).find((c) => String(c.id) === b.dataset.chat);
      if (!chat) return;
      state.chat = reopened(chat);
      hooks.render();
      $("thread")!.focus();
    };
  });
  $("forget-chats")?.addEventListener("click", () => {
    forgetChats(state.walletId);
    state.chat = emptyChat();
    hooks.render();
    $("open-chats")!.focus();
  });
}
