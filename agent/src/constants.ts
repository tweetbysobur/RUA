/** Shared by the agent, merchant, prover and the dashboard. Browser-safe. */
export const NETWORK = "stellar:testnet";
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
