/**
 * What this agent is willing to pay for, set by whoever runs it. This is a
 * layer in front of the mandate, not instead of it: the contract still
 * enforces the owner's private limits. It stops any website from spending the
 * mandate by answering with a 402 that names an approved merchant.
 */
import { existsSync, readFileSync } from "node:fs";
import type { PaymentRequirements } from "./payment.js";

export interface MerchantRule {
  /** Exact origin, like https://api.example.com */
  origin: string;
  /** Addresses this origin may ask to be paid at. Processors and aliases are listed here too. */
  payTo: string[];
  /** Highest price per request from this origin, in stroops. */
  maxAmount: string;
}

export interface AgentPolicy {
  /** Highest price per request from any origin, in stroops. */
  maxAmountPerRequest: string;
  merchants: MerchantRule[];
}

export function loadAgentPolicy(path: string): AgentPolicy {
  if (!existsSync(path)) throw new Error(`agent policy ${path} is missing, so the agent pays nobody. Copy agent/agent-policy.example.json.`);
  const p = JSON.parse(readFileSync(path, "utf8")) as AgentPolicy;
  if (!/^[0-9]+$/.test(p.maxAmountPerRequest) || !Array.isArray(p.merchants)) throw new Error("agent policy is malformed");
  for (const m of p.merchants) {
    if (new URL(m.origin).origin !== m.origin || !Array.isArray(m.payTo) || !/^[0-9]+$/.test(m.maxAmount)) {
      throw new Error(`agent policy entry for ${m.origin} is malformed`);
    }
  }
  return p;
}

export function ruleFor(policy: AgentPolicy, url: string): MerchantRule | null {
  const origin = new URL(url).origin;
  return policy.merchants.find((m) => m.origin === origin) ?? null;
}

/**
 * Throws with a plain reason unless this payment request is one the agent
 * should pay. `url` is the URL that answered with the 402.
 */
export function checkAgainstPolicy(policy: AgentPolicy, url: string, resourceUrl: string, r: PaymentRequirements): void {
  const rule = ruleFor(policy, url);
  if (!rule) throw new Error(`${new URL(url).origin} is not on this agent's merchant list`);
  if (new URL(resourceUrl).origin !== rule.origin) throw new Error("the 402 describes a resource on another origin");
  if (r.extra.resource !== new URL(url).pathname) throw new Error("the 402 is for another resource than the one requested");
  if (!rule.payTo.includes(r.payTo)) throw new Error(`${rule.origin} asked to be paid at an address this agent does not know for it`);
  const amount = BigInt(r.amount);
  const ceiling = [BigInt(rule.maxAmount), BigInt(policy.maxAmountPerRequest)].reduce((a, b) => (a < b ? a : b));
  if (amount > ceiling) throw new Error(`price ${r.amount} is above this agent's ceiling of ${ceiling}, so it needs the owner's approval`);
}

/** Follow redirects by hand, only to origins on the list. */
export async function fetchListed(policy: AgentPolicy, url: string, init?: RequestInit, hops = 3): Promise<{ res: Response; url: string }> {
  let current = url;
  for (let i = 0; i <= hops; i++) {
    if (!ruleFor(policy, current)) throw new Error(`${new URL(current).origin} is not on this agent's merchant list`);
    const res = await fetch(current, { ...init, redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    return { res, url: current };
  }
  throw new Error("too many redirects");
}
