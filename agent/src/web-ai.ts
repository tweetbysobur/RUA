/**
 * The AI model behind the dashboard's shopper. This function holds the model's
 * key and nothing else. The agent, its key and the owner's rules stay in the
 * browser, which runs the same loop as ai.ts and asks here for each next step.
 *
 * It answers only for the shopping job: the instructions and the tools are set
 * here, and the size of a conversation is capped, because the site is public.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { MAX_TURNS, type Message, type Model, SYSTEM, TOOLS, chatModel, modelSettings } from "./ai.js";
import { MAX_TASK } from "./web-shop-terms.js";

/** Used when the site sets only AI_API_KEY. A Fortytwo key says so in its first letters. */
export const defaultsFor = (key = "") =>
  key.replace(/\s+/g, "").startsWith("sk-ft-")
    ? { AI_BASE_URL: "https://api.fortytwo.network/v1", AI_MODEL: "qwen/qwen4-35b-a3b", AI_SPARE_MODEL: "fortytwo/laser-blue" }
    : { AI_BASE_URL: "https://api.z.ai/api/paas/v4", AI_MODEL: "glm-5.3" };
const MAX_BYTES = 40_000;
/** Steps one visitor may ask for in ten minutes: about six tasks. */
const MAX_STEPS = 40;
const WINDOW_MS = 600_000;

/** The conversation, or null if it is not one this shopper could have had. */
export function readConversation(body: unknown): Message[] | null {
  const list = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(list) || !list.length || list.length > MAX_TURNS * 4) return null;
  const clean: Message[] = [];
  for (const [i, m] of (list as Message[]).entries()) {
    if (!m || typeof m !== "object") return null;
    const content = typeof m.content === "string" ? m.content : "";
    // A question comes first, or after a finished answer.
    const last = clean.at(-1);
    if (i === 0 || (m.role === "user" && last?.role === "assistant" && !last.tool_calls)) {
      if (m.role !== "user" || !content.trim() || content.length > MAX_TASK) return null;
      clean.push({ role: "user", content });
    } else if (m.role === "assistant") {
      clean.push({ role: "assistant", content, ...(Array.isArray(m.tool_calls) && m.tool_calls.length ? { tool_calls: m.tool_calls } : {}) });
    } else if (m.role === "tool" && typeof m.tool_call_id === "string") {
      clean.push({ role: "tool", tool_call_id: m.tool_call_id, content });
    } else return null;
  }
  return clean;
}

/** Counts steps per visitor. Kept in memory, so it is a brake and not a guarantee. */
export function brake(max = MAX_STEPS, windowMs = WINDOW_MS) {
  const seen = new Map<string, { from: number; steps: number }>();
  return (who: string, now = Date.now()): boolean => {
    if (seen.size > 5_000) seen.clear();
    const s = seen.get(who);
    if (!s || now - s.from > windowMs) return seen.set(who, { from: now, steps: 1 }), true;
    return ++s.steps <= max;
  };
}

/** The reason a call failed, for the log, with the key taken out however it was broken up. */
export function reason(err: unknown, key = ""): string {
  const text = String((err as Error)?.message ?? err).replace(/bearer[\s\S]*/i, "Bearer [hidden]");
  return key ? text.replaceAll(key, "[hidden]").replaceAll(key.replace(/\s+/g, ""), "[hidden]") : text;
}

/** An address without a model, or the other way round, would mix two services. */
export function settingsFrom(env: Record<string, string | undefined>) {
  const own = env.AI_BASE_URL?.trim() || env.AI_MODEL?.trim();
  return modelSettings(own ? env : { ...env, ...defaultsFor(env.AI_API_KEY) });
}

function modelFrom(env: Record<string, string | undefined>): Model | null {
  try {
    return chatModel(settingsFrom(env), fetch, 1_500, { maxTokens: 3_000, timeoutMs: 25_000 });
  } catch {
    return null;
  }
}

async function read(req: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > MAX_BYTES) return null;
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts).toString("utf8");
}

const allowed = brake();

/** GET says whether a model is set up. POST takes the conversation and returns the model's next message. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const model = modelFrom(process.env);
  if (req.method === "GET") return send(200, { ready: Boolean(model) });
  if (req.method !== "POST") return send(405, { error: "only GET and POST" });
  if (!model) return send(503, { error: "This site has no AI model set up." });
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return send(403, { error: "Only the dashboard may ask." });
  // Vercel sets this header itself, so a visitor cannot choose it.
  const who = String(req.headers["x-real-ip"] ?? req.socket?.remoteAddress ?? "");
  if (!allowed(who)) return send(429, { error: "That was a lot of tasks. Try again in ten minutes." });
  let messages: Message[] | null = null;
  try {
    const text = await read(req);
    messages = text === null ? null : readConversation(JSON.parse(text));
  } catch {
    /* not JSON */
  }
  if (!messages) return send(400, { error: "That is not a shopping task." });
  try {
    const { content, tool_calls } = await model([{ role: "system", content: SYSTEM }, ...messages], TOOLS);
    send(200, { message: { role: "assistant", content: content ?? "", ...(tool_calls?.length ? { tool_calls } : {}) } });
  } catch (err) {
    console.error(`ai error: ${reason(err, process.env.AI_API_KEY)}`);
    send(502, { error: "The AI model did not answer. Try again in a minute." });
  }
}
