#!/usr/bin/env node
// Draws the Mermaid diagrams of the docs as the SVG files the site shows.
// Needs mermaid and playwright, which are not in package.json: npm i --no-save mermaid@11 playwright
// Usage: node --experimental-strip-types scripts/diagrams.mjs
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES } from "../src/docs/pages.ts";
import { diagramFile } from "../src/docs/render.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = fileURLToPath(new URL("../../", import.meta.url));
const font = readFileSync(join(root, "web/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64");

const sources = new Map();
for (const file of new Set(PAGES.map((p) => p.file)))
  for (const [, source] of readFileSync(join(root, file), "utf8").matchAll(/^```mermaid\n([\s\S]*?)\n```$/gm)) sources.set(diagramFile(source), source);

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<style>@font-face{font-family:"Geist Variable";src:url(data:font/woff2;base64,${font});font-weight:100 900}body{font-family:"Geist Variable"}</style><p>Aa</p>`);
await page.addScriptTag({ path: require.resolve("mermaid/dist/mermaid.min.js") });
const dir = dirname([...sources.keys()][0]);
for (const old of readdirSync(dir)) if (!sources.has(join(dir, old))) rmSync(join(dir, old));
for (const [file, source] of sources) {
  const svg = await page.evaluate(async (text) => {
    await document.fonts.ready;
    window.mermaid.initialize({ startOnLoad: false, fontFamily: '"Geist Variable", sans-serif', themeVariables: { fontSize: "15px" } });
    return (await window.mermaid.render("DRAWING", text)).svg;
  }, source);
  writeFileSync(file, `${svg}\n`);
  console.log("drew", file.slice(root.length));
}
await browser.close();
