import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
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
