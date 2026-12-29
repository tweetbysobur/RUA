/** What the dashboard knows. All of it comes from the chain, the owner's own file, or this browser's settings. */
import { type Alert, DEFAULT_THRESHOLDS, type LocalBudgets, type ProverEvent, type Thresholds, computeAlerts } from "../alerts";
import type { EventScan, Mandate, Status } from "../chain";

import { toHex } from "@agent/constants";
import { WEB_SHOP } from "@agent/web-shop-terms";
import type { Chat } from "../agent/chats";
import { keptAgents } from "../agent/keep";
import { mandateState } from "./logic";
import { setAssetUnit } from "../ui/format";

export interface LocalPolicy {
  budget: bigint;
  limit: bigint;
  merchants: string[];
  task: string;
  /** Made here and saved in this browser, not loaded from a file. */
  kept?: boolean;
}

export const emptyChat = (): Chat => ({ id: Date.now(), turns: [] });

export const state = {
  walletId: "",
  /** The connected account, or null when signed out. It may own the open wallet or not. */
  ownerAddress: null as string | null,
  /** The search for the connected account's own wallet, while none is open. */
  finding: "" as "" | "looking" | "none" | "failed",
  /** The moving picture on the sign in screen was paused. */
  still: false,
  /** Set when the browser wallet is on another network than testnet. */
  otherNetwork: false,
  status: null as Status | null,
  mandates: [] as Mandate[],
  events: null as EventScan | null,
  eventsError: "",
  loading: false,
  loadError: "",
  /** When the figures on screen were read, in ms. */
  loadedAt: 0,
  proverEvents: [] as ProverEvent[],
  /** Policies the owner loaded from disk, kept in memory only. */
  policies: {} as Record<number, LocalPolicy>,
  /** The conversation on the AI shopper page. */
  chat: emptyChat(),
  /** The question being typed. */
  draft: "",
  /** The site has an AI model set up. */
  aiReady: null as boolean | null,
  paymentFilter: "",
  tab: "payments" as "payments" | "changes",
};

/** Nothing from one wallet may show under another. */
export function resetWallet(walletId: string) {
  setAssetUnit("units");
  Object.assign(state, { walletId, status: null, mandates: [], events: null, eventsError: "", loadError: "", loadedAt: 0, proverEvents: [], policies: {}, chat: emptyChat(), draft: "", paymentFilter: "" });
}

export const isOwner = () => Boolean(state.ownerAddress && state.status && state.ownerAddress === state.status.owner);
/** The agent this browser runs under a mandate, if its rules are still the ones in force. */
export const keptFor = (m: Mandate) => keptAgents(state.walletId).find((a) => a.address === m.agent && a.commitment === toHex(m.commitment));
/** The mandate the shopping page works with: the one in the address, or the newest that still runs here. */
export function shopMandate(arg?: string): Mandate | undefined {
  const mine = state.mandates.filter((m) => m.status < 2 && keptFor(m)).reverse();
  return arg ? mine.find((m) => String(m.id) === arg) : (mine.find((m) => mandateState(m, nowSec()).live) ?? mine[0]);
}
/** The web shop takes one token, from wallets that use the site's verifier. */
export const canRunHere = () => Boolean(state.status && state.status.token === WEB_SHOP.asset && WEB_SHOP.verifiers.includes(state.status.verifier));

export function showKeptRules() {
  for (const m of state.mandates) {
    const p = keptFor(m)?.policy;
    if (p) state.policies[m.id] = { budget: BigInt(p.budget), limit: BigInt(p.per_payment_limit), merchants: p.merchants, task: p.task, kept: true };
  }
}
export const nowSec = () => Math.floor(Date.now() / 1000);

export function thresholds(): Thresholds {
  try {
    const t = JSON.parse(localStorage.getItem("rua.thresholds") ?? "null");
    if (t) return { ...DEFAULT_THRESHOLDS, ...t, largePayment: BigInt(t.largePayment ?? 0) };
  } catch {
    /* fall back to defaults */
  }
  return DEFAULT_THRESHOLDS;
}

export function alerts(): Alert[] {
  if (!state.events) return [];
  const budgets: LocalBudgets = {};
  for (const m of state.mandates) {
    const p = state.policies[m.id];
    if (p) budgets[m.id] = { budget: p.budget, validFrom: Number(m.valid_from), validUntil: Number(m.valid_until) };
  }
  const seen = settled();
  return computeAlerts(state.events.paid, state.events.other, state.proverEvents, thresholds(), budgets).map((a) => (a.settle && seen.includes(a.id) ? { ...a, level: "info", settle: false } : a));
}

/** Alerts the owner has looked at, kept in this browser. */
const settledKey = () => `rua.settled.${state.walletId}`;
function settled(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(settledKey()) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export const settle = (id: string) => localStorage.setItem(settledKey(), JSON.stringify([id, ...settled()].slice(0, 100)));
