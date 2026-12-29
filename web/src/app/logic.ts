/** Pure rules: routes, mandate state, agents and spending totals. No DOM, so it is unit tested. */
import type { PaidEvent } from "../alerts.ts";

export interface Route {
  page: string;
  arg?: string;
}

export function parseRoute(hash: string): Route {
  const [page = "", arg] = hash.replace(/^#\/?/, "").split("/");
  return arg ? { page, arg } : { page };
}

/** The one entity a route is about, used to match it across two screens. */
export function routeEntity(route: Route): string | null {
  if (!route.arg) return null;
  if (route.page === "mandates" && /^\d+$/.test(route.arg)) return `mandate:${route.arg}`;
  if (route.page === "shop") return `mandate:${route.arg}`;
  if (route.page === "agents") return `agent:${route.arg}`;
  if (route.page === "receipt") return `payment:${route.arg}`;
  return null;
}

/** An empty hash or "#/..." is the dashboard. "#home" and in-page anchors are the landing page. */
export function isLanding(hash: string, hasWallet: boolean): boolean {
  if (hash.startsWith("#/")) return false;
  if (hash === "" || hash === "#") return !hasWallet;
  return true;
}

export interface MandateLike {
  id: number;
  agent: string;
  status: number;
  valid_from: bigint;
  valid_until: bigint;
  spent: bigint;
  nonce: bigint;
}

export interface MandateState {
  label: "Active" | "Paused" | "Revoked" | "Completed" | "Expired" | "Scheduled" | "Unknown";
  tone: "ok" | "warn" | "stop" | "plain";
  live: boolean;
}

/** Stored status plus the states the clock decides. */
export function mandateState(m: MandateLike, now: number): MandateState {
  if (m.status === 2) return { label: "Revoked", tone: "stop", live: false };
  if (m.status === 3) return { label: "Completed", tone: "plain", live: false };
  if (m.status > 3) return { label: "Unknown", tone: "plain", live: false };
  if (BigInt(now) >= m.valid_until) return { label: "Expired", tone: "plain", live: false };
  if (BigInt(now) < m.valid_from) return { label: "Scheduled", tone: "plain", live: false };
  if (m.status === 1) return { label: "Paused", tone: "warn", live: false };
  return { label: "Active", tone: "ok", live: true };
}

export interface AgentSummary {
  address: string;
  mandates: number[];
  live: number;
  spent: bigint;
  payments: bigint;
}

/** The chain has no agent registry: an agent is any address that holds a mandate. */
export function agentsFrom(mandates: MandateLike[], now: number): AgentSummary[] {
  const by = new Map<string, AgentSummary>();
  for (const m of mandates) {
    const a = by.get(m.agent) ?? { address: m.agent, mandates: [], live: 0, spent: 0n, payments: 0n };
    a.mandates.push(m.id);
    if (mandateState(m, now).live) a.live++;
    a.spent += m.spent;
    a.payments += m.nonce;
    by.set(m.agent, a);
  }
  return [...by.values()].sort((a, b) => b.live - a.live || Number(b.spent > a.spent) - Number(a.spent > b.spent));
}

export interface Bucket {
  key: string;
  total: bigint;
  count: number;
}

export function totalBy(paid: PaidEvent[], key: (p: PaidEvent) => string): Bucket[] {
  const by = new Map<string, Bucket>();
  for (const p of paid) {
    const k = key(p);
    const b = by.get(k) ?? { key: k, total: 0n, count: 0 };
    b.total += p.amount;
    b.count++;
    by.set(k, b);
  }
  return [...by.values()].sort((a, b) => Number(b.total > a.total) - Number(a.total > b.total));
}

/**
 * Ledger windows for an event scan. RPC drops its oldest ledger every few
 * seconds, so the scan starts a little inside the range it reported.
 */
export function eventWindows(oldest: number, latest: number, size: number, margin = 30): number[] {
  const windows: number[] = [];
  for (let from = Math.min(oldest + margin, latest); from <= latest; from += size) windows.push(from);
  return windows;
}

/** How much of a mandate's window has passed, 0 to 1. */
export function windowPassed(m: MandateLike, now: number): number {
  const length = Number(m.valid_until - m.valid_from);
  return length > 0 ? Math.min(1, Math.max(0, (now - Number(m.valid_from)) / length)) : 1;
}

/** Bar length in percent of the largest value. */
export const share = (value: bigint, max: bigint) => (max > 0n ? Number((value * 1000n) / max) / 10 : 0);
