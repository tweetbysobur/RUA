/**
 * Owner alerts, worked out from public wallet events and, when the owner
 * connects it, the prover's owner-only events. Alerts only inform: they never
 * change a mandate or block a payment. The contract stays the only gate.
 */

export interface PaidEvent {
  kind: "paid";
  at: number;
  tx: string;
  mandate: number;
  merchant: string;
  amount: bigint;
  spent: bigint;
  /** Payment reference, hex. */
  reference?: string;
}

export interface WalletEvent {
  kind: "mandate" | "mandate_status" | "mandate_window" | "mandate_policy" | "paused" | "recovery_started" | "recovery_cancelled" | "owner_changed" | "withdraw";
  at: number;
  tx: string;
  mandate?: number;
  detail: string;
}

export interface ProverEvent {
  at: number;
  token: string;
  kind: string;
  mandate?: number;
}

export interface Thresholds {
  burstCount: number;
  burstMinutes: number;
  /** Stroops. 0 turns the alert off. */
  largePayment: bigint;
  refusalCount: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const DEFAULT_THRESHOLDS: Thresholds = { burstCount: 5, burstMinutes: 10, largePayment: 0n, refusalCount: 3 };

export interface Alert {
  id: string;
  at: number;
  level: "action" | "info";
  title: string;
  detail: string;
  mandate?: number;
  /** The owner may set it aside once they have looked. A running recovery stays. */
  settle?: boolean;
}

/** Budget the owner loaded from a policy file, per mandate. Never leaves the browser. */
export type LocalBudgets = Record<number, { budget: bigint; validFrom: number; validUntil: number }>;

export function computeAlerts(
  paid: PaidEvent[],
  other: WalletEvent[],
  prover: ProverEvent[],
  t: Thresholds = DEFAULT_THRESHOLDS,
  budgets: LocalBudgets = {},
): Alert[] {
  const alerts: Alert[] = [];
  const byMandate = new Map<number, PaidEvent[]>();
  for (const p of [...paid].sort((a, b) => a.at - b.at)) {
    const list = byMandate.get(p.mandate) ?? [];
    list.push(p);
    byMandate.set(p.mandate, list);
  }

  for (const [mandate, list] of byMandate) {
    // Bursts: N payments inside the window, reported once per burst.
    let lastBurstEnd = -Infinity;
    for (let i = t.burstCount - 1; i < list.length; i++) {
      const first = list[i - t.burstCount + 1]!;
      const last = list[i]!;
      if (last.at - first.at <= t.burstMinutes * 60 && first.at > lastBurstEnd) {
        alerts.push({
          id: `burst-${mandate}-${last.tx}`,
          at: last.at,
          level: "action",
          title: `${t.burstCount} payments in ${plural(Math.max(1, Math.round((last.at - first.at) / 60)), "minute")} on mandate ${mandate}`,
          detail: "If you asked for these, there is nothing to do. If not, open the mandate and pause it.",
          settle: true,
          mandate,
        });
        lastBurstEnd = last.at;
      }
    }
    // First payment to each merchant under this mandate.
    const seen = new Set<string>();
    for (const p of list) {
      if (!seen.has(p.merchant)) {
        seen.add(p.merchant);
        alerts.push({ id: `first-${mandate}-${p.merchant}`, at: p.at, level: "info", title: `First payment to ${p.merchant} on mandate ${mandate}`, detail: "", mandate });
      }
      if (t.largePayment > 0n && p.amount > t.largePayment) {
        alerts.push({ id: `large-${p.tx}`, at: p.at, level: "info", title: `Payment above your alert amount on mandate ${mandate}`, detail: "", mandate });
      }
    }
    // Fast budget use, only when the owner loaded the policy file.
    const b = budgets[mandate];
    const latest = list.at(-1);
    if (b && latest && b.budget > 0n) {
      const usedShare = Number((latest.spent * 1000n) / b.budget) / 1000;
      const timeShare = (latest.at - b.validFrom) / Math.max(1, b.validUntil - b.validFrom);
      if (usedShare >= 0.5 && timeShare <= 0.25) {
        alerts.push({
          id: `burn-${mandate}-${latest.tx}`,
          at: latest.at,
          level: "action",
          title: `Mandate ${mandate} used ${Math.round(usedShare * 100)}% of its budget in the first ${Math.round(timeShare * 100)}% of its time`,
          detail: "It cannot spend more than the total you set. If this is faster than you want, open the mandate and pause it.",
          settle: true,
          mandate,
        });
      }
    }
  }

  for (const e of other) {
    if (e.kind === "recovery_started") {
      // Only a recovery that nothing has ended yet still needs the owner.
      const ended = other.find((x) => (x.kind === "recovery_cancelled" || x.kind === "owner_changed") && x.at >= e.at);
      if (ended) {
        const how = ended.kind === "recovery_cancelled" ? "It was cancelled." : "Ownership has since changed.";
        alerts.push({ id: `rec-${e.tx}`, at: e.at, level: "info", title: "A recovery of this wallet was started", detail: how });
        continue;
      }
      alerts.push({ id: `rec-${e.tx}`, at: e.at, level: "action", title: "Someone started a recovery of this wallet", detail: `${e.detail} Payments are paused. If this was not you, cancel it.` });
    } else if (e.kind !== "withdraw") {
      alerts.push({ id: `chg-${e.tx}-${e.kind}`, at: e.at, level: "info", title: e.detail, detail: "", ...(e.mandate ? { mandate: e.mandate } : {}) });
    }
  }

  // Refusals and lockouts from the owner's prover.
  const refusals = prover.filter((e) => e.kind === "refused" || e.kind === "out_of_scope").sort((a, b) => a.at - b.at);
  const byToken = new Map<string, ProverEvent[]>();
  for (const r of refusals) byToken.set(r.token, [...(byToken.get(r.token) ?? []), r]);
  for (const [token, list] of byToken) {
    for (let i = t.refusalCount - 1; i < list.length; i += t.refusalCount) {
      const last = list[i]!;
      if (last.at - list[i - t.refusalCount + 1]!.at <= 3600) {
        alerts.push({ id: `ref-${token}-${last.at}`, at: last.at, level: "action", title: `${t.refusalCount} refused requests from ${token} within an hour`, detail: "The agent asked for payments its mandate does not allow. No money moved.", settle: true, ...(last.mandate ? { mandate: last.mandate } : {}) });
      }
    }
  }
  for (const e of prover.filter((x) => x.kind === "locked")) {
    alerts.push({ id: `lock-${e.token}-${e.at}`, at: e.at, level: "action", title: `The prover locked ${e.token} after too many refusals`, detail: "No money moved. The agent can ask again when the lock ends.", settle: true });
  }

  return alerts.sort((a, b) => b.at - a.at);
}
