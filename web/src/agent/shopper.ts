/**
 * The AI shopper in the dashboard. A model on the site's server decides what
 * to buy. Buying itself happens here, through the same prover and wallet
 * contract as the Buy buttons, so the model cannot get around the rules.
 */
import { type Message, type RunResult, runTask } from "@agent/ai";
import { WEB_SHOP } from "@agent/web-shop-terms";
import { formatAmount } from "../ui/format";
import { type Bought, named } from "./chats";
import type { KeptAgent } from "./keep";
import { buy } from "./run";

const AI = "/api/ai";

/** Whether this site has a model set up. */
export const aiReady = (): Promise<boolean> =>
  fetch(AI)
    .then((r) => r.json())
    .then((b: { ready?: boolean }) => b.ready === true)
    .catch(() => false);

async function next(messages: Message[]): Promise<Message> {
  // The server puts its own instructions in front, so ours stay here.
  const res = await fetch(AI, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: messages.filter((m) => m.role !== "system") }) });
  const body = (await res.json().catch(() => ({}))) as { message?: Message; error?: string };
  if (!res.ok || !body.message) throw new Error(body.error ?? "The AI model did not answer. Try again in a minute.");
  return body.message;
}

export const addressOf = (path: string) => `${location.origin}/api/shop${path}`;
export const itemAt = (url: string) => WEB_SHOP.items.find((i) => addressOf(i.path) === url);

export function shopFor(walletId: string, mandate: number, agent: KeptAgent, task: string, step: (text: string) => void, tried: (p: Bought) => void, wallet: string, before: Message[] = []): Promise<RunResult> {
  return runTask(
    task,
    (messages) => (step("Thinking"), next(messages)),
    {
      wallet: async () => wallet,
      catalog: async () => JSON.stringify(WEB_SHOP.items.map((i) => ({ url: addressOf(i.path), name: i.name, description: i.about, price: formatAmount(i.price) }))),
      async buy(url) {
        const item = itemAt(url);
        if (!item) {
          tried({ url, outcome: "not sold", detail: "" });
          return { status: 404, body: "" };
        }
        const result = await buy(walletId, mandate, agent, item.path, (text) => step(`${item.name}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`));
        tried("refused" in result ? { url, outcome: "refused", detail: result.refused } : { url, outcome: "bought", detail: result.tx, data: result.item });
        if ("refused" in result) return { status: 402, body: "", refused: result.refused };
        return { status: 200, body: named(item.name, result.item), paid: { hash: result.tx, amount: item.price, payTo: WEB_SHOP.payTo, challenge: "" } };
      },
    },
    () => {},
    before,
  );
}
