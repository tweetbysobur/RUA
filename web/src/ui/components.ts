/** Small HTML builders. Everything that takes outside data escapes it. */
import { esc } from "./format";
import { icon } from "./icons";

export type Tone = "ok" | "warn" | "stop" | "plain";

export const badge = (tone: Tone, label: string) => `<span class="badge ${tone}">${esc(label)}</span>`;

export const empty = (title: string, body: string) => `<div class="state"><strong>${esc(title)}</strong><div>${body}</div></div>`;

export const failure = (title: string, message: string, retryId?: string) =>
  `<div class="state error" role="alert"><strong>${esc(title)}</strong><div>${esc(message)}</div>${retryId ? `<button id="${retryId}" type="button" class="ghost">Try again</button>` : ""}</div>`;

export const banner = (tone: "warn" | "stop" | "plain", body: string) => `<div class="banner ${tone}">${icon("warn")}<div>${tone === "warn" ? "<strong>Warning.</strong> " : tone === "stop" ? "<strong>Problem.</strong> " : ""}${body}</div></div>`;

export const skeleton = (label: string) =>
  `<div class="card" aria-busy="true"><span class="sr-only">${esc(label)}</span><div class="skeleton big"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
