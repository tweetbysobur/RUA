import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Repo root: one level above this package. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const envFile = resolve(ROOT, "agent", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Run scripts/deploy.sh or copy agent/.env.example to agent/.env.`);
  return value;
}

export function fromRoot(path: string): string {
  return resolve(ROOT, path);
}

export const network = () => ({
  rpcUrl: env("RPC_URL"),
  networkPassphrase: env("NETWORK_PASSPHRASE"),
});
