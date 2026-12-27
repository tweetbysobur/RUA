/** What the dashboard knows. All of it comes from the chain, the owner's own file, or this browser's settings. */
import { type Alert, DEFAULT_THRESHOLDS, type LocalBudgets, type ProverEvent, type Thresholds, computeAlerts } from "../alerts";
import type { EventScan, Mandate, Status } from "../chain";

import { setAssetUnit } from "../ui/format";

export interface LocalPolicy {
  budget: bigint;
  limit: bigint;
  merchants: string[];
  task: string;
}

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
  paymentFilter: "",
  tab: "payments" as "payments" | "changes",
};

/** Nothing from one wallet may show under another. */
export function resetWallet(walletId: string) {
  setAssetUnit("units");
  Object.assign(state, { walletId, status: null, mandates: [], events: null, eventsError: "", loadError: "", loadedAt: 0, proverEvents: [], policies: {}, paymentFilter: "" });
}

export const isOwner = () => Boolean(state.ownerAddress && state.status && state.ownerAddress === state.status.owner);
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
  return computeAlerts(state.events.paid, state.events.other, state.proverEvents, thresholds(), budgets);
}
