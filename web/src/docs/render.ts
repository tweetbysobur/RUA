/** Turns the Markdown files of this repository into the docs pages. Runs when the site is built, never in the browser. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked, type Token, type Tokens } from "marked";
import { REPOSITORY } from "../links.ts";
import { type Scene, bowl, scene, tablet, traveller, watchtower } from "../ui/scene.ts";
import { PAGES, type Page, href } from "./pages.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const SITE = "https://rua.abdulsobur.xyz/";

export const diagramFile = (source: string) => join(root, "web/src/docs/diagrams", `${createHash("sha256").update(source.trim()).digest("hex").slice(0, 12)}.svg`);

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (md: string) => md.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "");
/** The anchor GitHub gives a heading, so a link works in both places. */
const anchor = (md: string) => plain(md).trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

interface Section {
  /** The heading as text, or "" for the words before the first one. */
  name: string;
  depth: number;
  id: string;
  tokens: Token[];
}

const files = new Map<string, Section[]>();
/** A file cut at its headings. */
function sections(file: string): Section[] {
  const known = files.get(file);
  if (known) return known;
  const seen = new Map<string, number>();
  const out: Section[] = [{ name: "", depth: 1, id: "", tokens: [] }];
  for (const token of new Marked().lexer(readFileSync(join(root, file), "utf8"))) {
    if (token.type !== "heading") {
      out.at(-1)!.tokens.push(token);
      continue;
    }
    const heading = token as Tokens.Heading;
    const base = anchor(heading.text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ name: plain(heading.text), depth: heading.depth, id: n ? `${base}-${n}` : base, tokens: [] });
  }
  files.set(file, out);
  return out;
}

/** The parts of a file that a page shows. The first heading is dropped, because the page has its own title. */
function parts(page: Page): Section[] {
  const all = sections(page.file);
  if (!page.take) return all.filter((s) => s.name || s.tokens.length).map((s, i) => (i ? s : { ...s, name: "" }));
  return page.take.flatMap((entry, i) => {
    const alone = entry.endsWith("!");
    const at = all.findIndex((s) => s.name === (alone ? entry.slice(0, -1) : entry));
    if (at < 0) throw new Error(`${page.file} has no heading "${entry}"`);
    const top = all[at]!;
    let end = at + 1;
    while (!alone && end < all.length && all[end]!.depth > top.depth) end++;
    // The first part gives up its heading. Its parts move up to fill the gap, and every other part starts at level 2.
    const first = i === 0 && !(page.take!.length > 1 && /^Step /.test(entry));
    return all.slice(at, end).map((s, k) => ({ ...s, name: first && !k ? "" : s.name, depth: 2 + s.depth - top.depth - (first ? 1 : 0) }));
  });
}

/** Where each heading of each file ended up on the site. */
const places = new Map<string, string>();
for (const page of PAGES) for (const s of parts(page)) if (s.id) places.set(`${page.file}#${s.id}`, href(page) + (s.name ? `#${s.id}` : ""));

/** Images the pages use, from the root of the repository. */
export const images = new Set<string>();

/** A link in a file, as a link on the site. What the site does not have opens on GitHub. */
export function link(file: string, to: string): string {
  if (to.startsWith(SITE)) return to.replace(SITE, "/");
  if (/^[a-z]+:/.test(to)) return to;
  const [path = "", hash = ""] = to.split("#");
  const target = path ? posix.normalize(posix.join(dirname(file), path)).replace(/\/$/, "") : file;
  const known = hash && places.get(`${target}#${hash}`);
  if (known) return known;
  const whole = PAGES.find((p) => p.file === target && !p.take);
  if (whole && !hash) return href(whole);
  if (target === "docs/README.md" || (target === "README.md" && !hash)) return "/docs/";
  if (!existsSync(join(root, target))) throw new Error(`${file} links to ${to}, which is not there`);
  return `${REPOSITORY}/${statSync(join(root, target)).isDirectory() ? "tree" : "blob"}/main/${target}${hash ? `#${hash}` : ""}`;
}

export const imageName = (path: string) => `docs/img/${posix.basename(path)}`;
function image(file: string, src: string): string {
  const path = posix.normalize(posix.join(dirname(file), src));
  images.add(path);
  return `/${imageName(path)}`;
}

let drawings = 0;
let tables = 0;
function diagram(source: string): string {
  const file = diagramFile(source);
  // A new diagram shows as text until someone runs scripts/diagrams.mjs. A test says so too.
  if (!existsSync(file)) return `<pre><code>${escape(source)}</code></pre>`;
  const id = `drawing-${++drawings}`;
  const svg = readFileSync(file, "utf8").replaceAll("DRAWING", id);
  // Never so small that the words cannot be read. A wide drawing scrolls.
  const least = Math.round(Number(/viewBox="\S+ \S+ (\S+)/.exec(svg)?.[1]) * 0.72);
  return `<div class="drawing" tabindex="0" role="region" aria-label="Diagram ${drawings}" style="--least: ${least}px">${svg}</div>`;
}

function markdown(file: string, tokens: Token[]): string {
  const marked = new Marked({
    renderer: {
      code: ({ text, lang }) =>
        lang === "mermaid" ? diagram(text) : `<div class="code"><button type="button" class="ghost small" data-copy hidden>Copy</button><pre tabindex="0"><code>${escape(text)}</code></pre></div>`,
      link({ href: to, tokens: words }) {
        return `<a href="${escape(link(file, to))}">${this.parser.parseInline(words)}</a>`;
      },
      image: ({ href: src, text }) => `<img src="${image(file, src)}" alt="${escape(text)}" loading="lazy" />`,
      html: ({ text }) => text.replace(/(<img[^>]*?\ssrc=")([^"]+)(")/g, (_, a: string, src: string, b: string) => `${a}${image(file, src)}${b} loading="lazy"`),
      table(token) {
        const cell = (tag: string, c: Tokens.TableCell) => `<${tag}${tag === "th" ? ' scope="col"' : ""}>${this.parser.parseInline(c.tokens)}</${tag}>`;
        const pictures = token.rows.every((r) => r.every((c) => c.text.startsWith("<img")));
        return `<div class="table${pictures ? " pictures" : ""}" tabindex="0" role="region" aria-label="Table ${++tables}"><table><thead><tr>${token.header.map((c) => cell(c.text ? "th" : "td", c)).join("")}</tr></thead><tbody>${token.rows.map((r) => `<tr>${r.map((c) => cell("td", c)).join("")}</tr>`).join("")}</tbody></table></div>`;
      },
    },
  });
  return marked.parser(Object.assign(tokens, { links: {} }) as never);
}

/** The first page of each group opens on the dunes, with something from RUA's own artwork in them. */
const ART: Record<string, Partial<Scene>> = {
  "What RUA is": { prop: () => traveller(930, 128, 92) },
  "Use it in your browser": { gate: "open", gateAt: 0.8, walker: 0.55 },
  "System architecture": { prop: () => tablet(930, 134, 1.25) },
  "One-command demo": { prop: () => watchtower(930, 136, 1.05) },
  "Real payments": { prop: () => bowl(930, 134, 1.7) },
};
const sand = (page: Page) => (ART[page.title] ? `<div class="sand" aria-hidden="true">${scene({ seed: "docs", width: 1200, height: 150, sky: false, ...ART[page.title] })}</div>` : "");

export interface Rendered {
  /** File under the site's root. */
  out: string;
  title: string;
  description: string;
  body: string;
}

export function render(page: Page): Rendered {
  drawings = tables = 0;
  const list = parts(page);
  const at = PAGES.indexOf(page);
  const body = list.map((s) => (s.name ? `<h${s.depth} id="${s.id}"><a href="#${s.id}">${escape(s.name)}</a></h${s.depth}>` : "") + markdown(page.file, s.tokens)).join("\n");
  const contents = list.filter((s) => s.name && s.depth === 2);
  const groups = [...new Set(PAGES.map((p) => p.group))];
  const menu = groups
    .map((g) => `<h2>${g}</h2><ul>${PAGES.filter((p) => p.group === g).map((p) => `<li><a href="${href(p)}"${p === page ? ' aria-current="page"' : ""}>${p.title}</a></li>`).join("")}</ul>`)
    .join("");
  const step = (p: Page | undefined, word: string) => (p ? `<a href="${href(p)}" rel="${word === "Next" ? "next" : "prev"}"><span>${word}</span>${p.title}</a>` : "<span></span>");
  const first = list.flatMap((s) => s.tokens).find((t) => t.type === "paragraph") as Tokens.Paragraph | undefined;
  return {
    out: `${href(page).slice(1)}index.html`,
    title: page.slug ? `${page.title} | RUA docs` : "RUA docs",
    description: escape(plain(first?.text ?? page.title).replace(/\s+/g, " ").slice(0, 200)),
    body: `<details class="menu"><summary>All docs pages<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><nav aria-label="Docs, small screens">${menu}</nav></details>
<nav class="side" aria-label="Docs">${menu}</nav>
<main id="content" tabindex="-1">${sand(page)}<article><h1>${page.title}</h1>
${body}</article>
<nav class="steps" aria-label="Next and previous page">${step(PAGES[at - 1], "Previous")}${step(PAGES[at + 1], "Next")}</nav>
<p class="source"><a href="${REPOSITORY}/blob/main/${page.file}">See the source of this page on GitHub</a></p></main>
${contents.length > 1 ? `<nav class="contents" aria-labelledby="contents-title"><h2 id="contents-title">On this page</h2><ul>${contents.map((s) => `<li><a href="#${s.id}">${escape(s.name)}</a></li>`).join("")}</ul></nav>` : ""}`,
  };
}

/** Fills the empty page (docs.html) with one docs page. */
export const fill = (template: string, page: Rendered) =>
  template.replaceAll("%TITLE%", () => page.title).replaceAll("%DESCRIPTION%", () => page.description).replace("<!--page-->", () => page.body).replace(/(["'])\.\/(assets\/|favicon)/g, "$1/$2");

/** Every page, and the images they use. */
export function site(): { pages: Rendered[]; images: string[] } {
  files.clear();
  images.clear();
  return { pages: PAGES.map(render), images: [...images] };
}
export const read = (path: string) => readFileSync(join(root, path));
