import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PAGES, href } from "../src/docs/pages.ts";
import { diagramFile, link, site } from "../src/docs/render.ts";

const { pages, images } = site();
const at = new Map(pages.map((p) => [`/${p.out.replace("index.html", "")}`, p.body]));

test("every link inside the docs goes to a page and a heading that exist", () => {
  for (const page of pages)
    for (const [, to = ""] of page.body.matchAll(/ href="(\/docs\/[^"]*|#[^"]*)"/g)) {
      const [path = "", hash] = to.split("#");
      const body = path ? at.get(path) : page.body;
      assert.ok(body, `${page.out} links to ${to}`);
      if (hash) assert.ok(body.includes(`id="${hash}"`), `${page.out} links to ${to}`);
    }
});

test("links to what the site does not have open on GitHub", () => {
  assert.equal(link("README.md", "docs/circuit.md"), "/docs/the-proof/");
  assert.equal(link("README.md", "#step-3-start-an-agent-in-your-browser"), "/docs/in-your-browser/#step-3-start-an-agent-in-your-browser");
  assert.equal(link("docs/circuit.md", "../keys/README.md"), "https://github.com/tweetbysobur/RUA/blob/main/keys/README.md");
  assert.equal(link("README.md", "https://rua.abdulsobur.xyz/?wallet=C#/"), "/?wallet=C#/");
  assert.throws(() => link("README.md", "docs/gone.md"));
});

test("every diagram has a drawing, and every image is there", () => {
  for (const file of new Set(PAGES.map((p) => p.file)))
    for (const [, source = ""] of readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").matchAll(/^```mermaid\n([\s\S]*?)\n```$/gm))
      assert.ok(existsSync(diagramFile(source)), `a diagram in ${file} changed: run scripts/diagrams.mjs`);
  for (const image of images) assert.ok(existsSync(new URL(`../../${image}`, import.meta.url)), image);
});

test("the docs links in the site open a real page", () => {
  for (const file of ["landing/landing.ts", "app/views.ts", "app/guide.ts"]) {
    const code = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const to = [...code.matchAll(/href="(\/docs\/[^"$]*)"/g), ...code.matchAll(/\bdoc\("([^"]*)"/g)].map((m) => (m[1]!.startsWith("/") ? m[1]! : `/docs/${m[1]}`));
    assert.ok(to.length, file);
    for (const each of to) {
      const [path = "", hash] = each.split("#");
      assert.ok(at.get(path)?.includes(hash ? `id="${hash}"` : "<h1>"), `${file} links to ${each}`);
    }
  }
  assert.equal(href(PAGES[0]!), "/docs/");
});
