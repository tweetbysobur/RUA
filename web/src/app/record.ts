/** What a payment bought. The ledger has the shop's address and the exact price, and each of its items has a price of its own. */
export const boughtItem = (p: { merchant: string; amount: bigint }): string | undefined =>
  p.merchant === WEB_SHOP.payTo ? WEB_SHOP.items.find((i) => i.price === p.amount)?.name : undefined;

/** What the AI may know about the open wallet: only what anyone can read on the ledger. The limits are not in it. */
import { WEB_SHOP } from "@agent/web-shop-terms";
import type { PaidEvent } from "../alerts";
import type { Mandate, Status } from "../chain";
import { formatAmount } from "../ui/format";
import { mandateState } from "./logic";

const day = (unix: bigint | number) => `${new Date(Number(unix) * 1000).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" })} UTC`;

export function walletRecord(status: Pick<Status, "balance" | "paused">, mandates: Mandate[], paid: PaidEvent[], now: number): string {
  const latest = mandates.at(-1);
  return JSON.stringify({
    now: day(now),
    balance: formatAmount(status.balance),
    all_agent_payments_paused: status.paused,
    mandates_in_total: mandates.length,
    latest_mandate: latest ? `Mandate #${latest.id}` : "none",
    mandates: mandates.slice(-8).reverse().map((m) => ({
      name: `Mandate #${m.id}`,
      status: mandateState(m, now).label,
      starts: day(m.valid_from),
      ends: day(m.valid_until),
      spent_so_far: formatAmount(m.spent),
      payments: Number(m.nonce),
    })),
    latest_payments: [...paid].sort((a, b) => b.at - a.at).slice(0, 5).map((p) => ({ time: day(p.at), amount: formatAmount(p.amount), bought: boughtItem(p) ?? "an item from another seller", mandate: `Mandate #${p.mandate}` })),
  });
}
