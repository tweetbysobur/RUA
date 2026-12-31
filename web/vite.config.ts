import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Connect, type Plugin, defineConfig } from "vite";
import ai from "../agent/src/web-ai.js";
import shop from "../agent/src/web-shop.js";
import { docs } from "./src/docs/plugin.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The AI shopper's model, if this computer has one set up. The key stays on the server side.
if (!process.env.VERCEL && existsSync(here("../agent/ai.env"))) process.loadEnvFile(here("../agent/ai.env"));

/** The demo shop and the AI shopper's model, which run as web functions on the live site. */
const shopHere: Connect.NextHandleFunction = (req, res, next) =>
  req.url?.startsWith("/api/shop") ? void shop(req, res) : req.url?.startsWith("/api/ai") ? void ai(req, res) : next();
const demoShop: Plugin = {
  name: "demo-shop",
  configureServer: (s) => void s.middlewares.use(shopHere),
  configurePreviewServer: (s) => void s.middlewares.use(shopHere),
};

export default defineConfig({
  plugins: [demoShop, docs],
  build: { rolldownOptions: { input: { index: here("index.html"), docs: here("docs.html") } } },
  worker: { format: "es" },
  // Only the public proving key and the shared code, never the private files next to them.
  server: { fs: { allow: [".", "../agent/src", "../keys"] } },
  base: "./",
  define: { global: "globalThis" },
  resolve: {
    alias: {
      // Receipt checks are shared with the agent and merchant, so they cannot drift.
      "@agent": here("../agent/src"),
      // Shared files resolve the SDK from this package, not from agent/.
      "@stellar/stellar-sdk": here("./node_modules/@stellar/stellar-sdk"),
    },
  },
});
