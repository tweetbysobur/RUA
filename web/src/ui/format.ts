/** Formatting shared by every screen. Amounts stay bigint until printed. */
export const XLM = 10_000_000n;

export function formatXlm(stroops: bigint): string {
  const sign = stroops < 0n ? "-" : "";
  const v = stroops < 0n ? -stroops : stroops;
  const frac = (v % XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${(v / XLM).toLocaleString("en-US")}${frac ? "." + frac : ""} XLM`;
}

export function parseXlm(input: string): bigint {
  const m = input.trim().match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!m) throw new Error("Enter an amount like 2 or 2.5");
  const amount = BigInt(m[1]!) * XLM + BigInt((m[2] ?? "").padEnd(7, "0"));
  if (amount <= 0n) throw new Error("Amount must be above zero");
  return amount;
}

/** Only for the wallet button, where the full address is in the label next to it. */
export const short = (s: string) => `${s.slice(0, 4)}...${s.slice(-4)}`;
export const when = (unix: bigint | number) => new Date(Number(unix) * 1000).toLocaleString();
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const isContractId = (s: string) => /^C[A-Z2-7]{55}$/.test(s);
