/** Talks with the AI shopper, saved in this browser only. */
import type { Message, Purchase } from "@agent/ai";

export interface Bought extends Purchase {
  /** What the shop sent back. */
  data?: unknown;
}

/** One question, or one item bought by hand, and how it ended. */
export interface Turn {
  question: string;
  /** Asked of the AI, not bought by hand. */
  ai: boolean;
  busy?: boolean;
  step?: string;
  purchases: Bought[];
  answer?: string;
  error?: string;
}
export interface Chat {
  /** When it began, in ms. */
  id: number;
  turns: Turn[];
}

const KEEP = 20;
const at = (wallet: string) => `rua.chats.${wallet}`;

export function pastChats(wallet: string): Chat[] {
  try {
    const list = JSON.parse(localStorage.getItem(at(wallet)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function keepChat(wallet: string, chat: Chat) {
  try {
    localStorage.setItem(at(wallet), JSON.stringify([chat, ...pastChats(wallet).filter((c) => c.id !== chat.id)].slice(0, KEEP)));
  } catch {
    /* it lasts until the page closes */
  }
}
export const forgetChats = (wallet: string) => localStorage.removeItem(at(wallet));

/** A page closed in the middle of a purchase cannot say how it ended. */
export const reopened = (chat: Chat): Chat => ({
  ...chat,
  turns: chat.turns.map((t) => (t.busy ? { ...t, busy: false, error: "The page was closed before this ended. Look in Payments for what was paid." } : t)),
});

/** What the shop sent back, with the item's name, so the model cannot take one item for another. */
export const named = (item: string, data: unknown): string => JSON.stringify({ item, data: data ?? null });

/** The model never sees more of one item than this, in characters. */
const MAX_ITEM = 2_500;

/**
 * What the model hears about earlier questions: the real record of what was
 * bought, what came back and what was refused. With only its old words it
 * cannot tell whether they were true, and may take them back or buy again.
 */
export function earlier(turns: Turn[], nameOf: (url: string) => string): Message[] {
  return turns
    .filter((t) => !t.busy && !t.error)
    .slice(-3)
    .flatMap((t, n): Message[] => {
      const calls = t.purchases.map((p, i) => ({ id: `before-${n}-${i}`, type: "function" as const, function: { name: "buy", arguments: JSON.stringify({ url: p.url, reason: "The question needs it" }) } }));
      return [
        { role: "user", content: t.question },
        ...(calls.length ? [{ role: "assistant" as const, content: "", tool_calls: calls }] : []),
        ...t.purchases.map((p, i) => ({ role: "tool" as const, tool_call_id: calls[i]!.id, content: p.outcome === "bought" ? named(nameOf(p.url), p.data).slice(0, MAX_ITEM) : p.outcome === "refused" ? "Refused by the wallet's rules. Nothing was paid." : "Not for sale. Nothing was paid." })),
        { role: "assistant", content: t.answer || "Done." },
      ];
    });
}
