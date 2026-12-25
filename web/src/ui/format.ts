/** Formatting shared by every screen. Amounts stay bigint until printed. */
export const UNIT = 10_000_000n; // Stellar assets use 7 decimals

/** Circle's testnet USDC, as its token contract names itself. */
export const TESTNET_USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

/** The label for wallet amounts. Anyone can call a token "USDC", so only Circle's gets the name. */
export const unitFor = (tokenName: string) => (tokenName === "native" ? "XLM" : tokenName === TESTNET_USDC ? "USDC" : "units");

let unit = "units";
/** Set from the open wallet's own token each time it is read. */
export const setAssetUnit = (next: string) => {
  unit = next;
};
export const assetUnit = () => unit;

/** The number alone, such as "1,234.5". */
export function formatUnits(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const v = value < 0n ? -value : value;
  const frac = (v % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${(v / UNIT).toLocaleString("en-US")}${frac ? "." + frac : ""}`;
}

/** A wallet amount, in the wallet's token. */
export const formatAmount = (value: bigint) => `${formatUnits(value)} ${unit}`;
/** Network fees are always paid in XLM. */
export const formatXlm = (stroops: bigint) => `${formatUnits(stroops)} XLM`;

export function parseAmount(input: string): bigint {
  const m = input.trim().match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!m) throw new Error("Enter an amount like 2 or 2.5");
  const amount = BigInt(m[1]!) * UNIT + BigInt((m[2] ?? "").padEnd(7, "0"));
  if (amount <= 0n) throw new Error("Amount must be above zero");
  return amount;
}

/** Only for the wallet button, where the full address is in the label next to it. */
export const short = (s: string) => `${s.slice(0, 4)}...${s.slice(-4)}`;
export const when = (unix: bigint | number) => new Date(Number(unix) * 1000).toLocaleString();
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const isContractId = (s: string) => /^C[A-Z2-7]{55}$/.test(s);
