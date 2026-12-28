/** Small HTML builders. Everything that takes outside data escapes it. */
import { esc } from "./format";
import { type IconName, icon } from "./icons";

export type Tone = "ok" | "warn" | "stop" | "plain";

export const badge = (tone: Tone, label: string) => `<span class="badge ${tone}">${esc(label)}</span>`;

export const empty = (title: string, body: string) => `<div class="state"><strong>${esc(title)}</strong><div>${body}</div></div>`;

export const failure = (title: string, message: string, retryId?: string) =>
  `<div class="state error" role="alert"><strong>${esc(title)}</strong><div>${esc(message)}</div>${retryId ? `<button id="${retryId}" type="button" class="ghost">Try again</button>` : ""}</div>`;

export const banner = (tone: "warn" | "stop" | "plain", body: string) => `<div class="banner ${tone}">${icon("warn")}<div>${tone === "warn" ? "<strong>Warning.</strong> " : tone === "stop" ? "<strong>Problem.</strong> " : ""}${body}</div></div>`;

export const skeleton = (label: string) =>
  `<div class="card" aria-busy="true"><span class="sr-only">${esc(label)}</span><div class="skeleton big"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;

// ----- Panels: a header strip that folds the content under it. The browser remembers what was folded. -----

const FOLDS = "rua.folds";
let folds: Record<string, boolean> = {};
try {
  folds = JSON.parse(localStorage.getItem(FOLDS) ?? "{}") ?? {};
} catch {
  /* nothing saved */
}
export function rememberFold(id: string, open: boolean) {
  folds[id] = open;
  try {
    localStorage.setItem(FOLDS, JSON.stringify(folds));
  } catch {
    /* private mode: it lasts until the page closes */
  }
}
export const isOpen = (id: string, byDefault = true) => folds[id] ?? byDefault;

interface Panel {
  id: string;
  icon: IconName;
  /** HTML. Escape outside data first. */
  title: string;
  body: string;
  /** Shown at the right of the strip, also while folded. */
  aside?: string;
  /** A link beside the strip. It is not part of the fold control. */
  link?: string;
  open?: boolean;
  entity?: string;
}
export const panel = (p: Panel) => `<section class="panel${p.link ? " linked" : ""}"${p.entity ? ` data-entity="${esc(p.entity)}"` : ""}>
  <details data-fold="${esc(p.id)}"${isOpen(p.id, p.open) ? " open" : ""}><summary>${icon(p.icon)}<h2${p.entity ? ` data-part="title"` : ""}>${p.title}</h2>${p.aside ? `<span class="aside">${p.aside}</span>` : ""}${icon("chevron")}</summary><div class="panel-body">${p.body}</div></details>${p.link ?? ""}
</section>`;
