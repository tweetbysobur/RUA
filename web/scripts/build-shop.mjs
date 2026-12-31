// On Vercel, packs the site: the pages as files, and two web functions, the demo
// shop under /api/shop and the AI shopper's model under /api/ai. Elsewhere it does
// nothing, because `vite dev` and `vite preview` serve both themselves.
// To try it here: VERCEL=1 npm run build
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

if (!process.env.VERCEL) process.exit(0);
const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const out = here(".vercel/output");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(here("dist"), `${out}/static`, { recursive: true });

async function pack(name, source, maxDuration) {
  const fn = `${out}/functions/api/${name}.func`;
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    resolve: { alias: { "@stellar/stellar-sdk": here("node_modules/@stellar/stellar-sdk") } },
    ssr: { noExternal: true },
    build: { ssr: here(`../agent/src/${source}`), outDir: fn, emptyOutDir: true, target: "node22", rolldownOptions: { output: { entryFileNames: "index.mjs", codeSplitting: false } } },
  });
  writeFileSync(`${fn}/package.json`, `{"type":"module"}\n`);
  writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration }));
}
await pack("shop", "web-shop.ts", 30);
await pack("ai", "web-ai.ts", 60);
writeFileSync(`${out}/config.json`, JSON.stringify({ version: 3, routes: [{ src: "^/api/shop(?:/.*)?$", dest: "/api/shop" }, { src: "^/docs/?$", dest: "/docs/index.html" }, { src: "^/docs/([a-z-]+)/?$", dest: "/docs/$1/index.html" }, { handle: "filesystem" }] }));
console.log("packed the site, the demo shop and the AI shopper");
