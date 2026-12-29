// On Vercel, packs the site and the demo shop together: the pages as files and
// agent/src/web-shop.ts as one web function under /api/shop. Elsewhere it does
// nothing, because `vite dev` and `vite preview` serve the shop themselves.
// To try it here: VERCEL=1 npm run build
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

if (!process.env.VERCEL) process.exit(0);
const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const out = here(".vercel/output");
const fn = `${out}/functions/api/shop.func`;

rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync(here("dist"), `${out}/static`, { recursive: true });
await build({
  configFile: false,
  logLevel: "warn",
  publicDir: false,
  resolve: { alias: { "@stellar/stellar-sdk": here("node_modules/@stellar/stellar-sdk") } },
  ssr: { noExternal: true },
  build: { ssr: here("../agent/src/web-shop.ts"), outDir: fn, emptyOutDir: true, target: "node22", rolldownOptions: { output: { entryFileNames: "index.mjs", codeSplitting: false } } },
});
writeFileSync(`${fn}/package.json`, `{"type":"module"}\n`);
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 30 }));
writeFileSync(`${out}/config.json`, JSON.stringify({ version: 3, routes: [{ src: "^/api/shop(?:/.*)?$", dest: "/api/shop" }, { handle: "filesystem" }] }));
console.log("packed the site and the demo shop");
