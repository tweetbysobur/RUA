/**
 * Ledger keys, as base64 XDR, of the entries scripts/extend-ttl.sh keeps live.
 *   node --import tsx src/storage-keys.ts mandate <id>
 *   node --import tsx src/storage-keys.ts balance <wallet contract id>
 */
import { pathToFileURL } from "node:url";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

/** Key of a mandate in the wallet's persistent storage. */
export function mandateKey(id: number): string {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Mandate"), nativeToScVal(id, { type: "u32" })]).toXDR("base64");
}

/**
 * Key of a contract's balance in a Stellar asset contract. The wallet's money
 * sits in this entry of the token contract, not in the wallet's own storage.
 */
export function balanceKey(holder: string): string {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Balance"), new Address(holder).toScVal()]).toXDR("base64");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [kind, value = ""] = process.argv.slice(2);
  if (kind === "mandate" && /^[1-9][0-9]*$/.test(value)) process.stdout.write(mandateKey(Number(value)));
  else if (kind === "balance") process.stdout.write(balanceKey(value));
  else throw new Error("usage: storage-keys.ts mandate <id> | balance <contract id>");
}
