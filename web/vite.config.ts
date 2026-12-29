import { fileURLToPath } from "node:url";
import { type Connect, type Plugin, defineConfig } from "vite";
import shop from "../agent/src/web-shop.js";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** The demo shop, which runs as a web function on the live site. */
const shopHere: Connect.NextHandleFunction = (req, res, next) => (req.url?.startsWith("/api/shop") ? void shop(req, res) : next());
const demoShop: Plugin = {
  name: "demo-shop",
  configureServer: (s) => void s.middlewares.use(shopHere),
  configurePreviewServer: (s) => void s.middlewares.use(shopHere),
};

export default defineConfig({
  plugins: [demoShop],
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
