import { payAndFetch, presentCopiedPayment } from "./agent.js";
import { env } from "./config.js";
import { MANDATE_STATUS, RuaWallet } from "./wallet.js";

// Both tokens the demo can use, XLM and testnet USDC, have 7 decimals.
const UNIT = 10_000_000n;
const amount = (v: bigint) => `${v / UNIT}.${(v % UNIT).toString().padStart(7, "0")} ${process.env.TOKEN_SYMBOL ?? "XLM"}`;

async function main() {
  const [command, arg] = process.argv.slice(2);
  if (command === "fetch" && arg) {
    const result = await payAndFetch(arg, (line) => console.log(`agent: ${line}`));
    if (result.refused) {
      console.log(`agent: did not pay (${result.refused})`);
      process.exitCode = 2;
      return;
    }
    console.log(`merchant answered ${result.status}`);
    if (result.settlement) console.log(`PAYMENT-RESPONSE: success=${result.settlement.success} tx=${result.settlement.transaction}`);
    if (result.receipt) console.log(`receipt: payment #${result.receipt.nonce} from wallet ${result.receipt.wallet}, reference ${result.receipt.reference}`);
    console.log(result.body);
    return;
  }
  if (command === "copy-payment" && arg && process.argv[4]) {
    // Shows what happens to someone who copies a payment's hash from the ledger.
    const tx = process.argv[4];
    const result = await presentCopiedPayment(arg, tx);
    console.log(`observer presented tx ${tx}: merchant answered ${result.status}${result.error ? ` (${result.error})` : ""}`);
    if (result.status === 200) process.exitCode = 3;
    return;
  }
  if (command === "status") {
    const wallet = await RuaWallet.readOnly(env("WALLET_ID"));
    const s = await wallet.status();
    console.log(`wallet      ${env("WALLET_ID")}`);
    console.log(`owner       ${s.owner}`);
    console.log(`balance     ${amount(s.balance)}`);
    console.log(`paused      ${s.paused ? "yes" : "no"}`);
    console.log(`mandates    ${s.mandates}`);
    for (let id = 1; id <= s.mandates; id++) {
      const m = await wallet.mandate(id);
      const state = MANDATE_STATUS[m.status] ?? "?";
      const ends = new Date(Number(m.valid_until) * 1000).toISOString();
      console.log(`  #${id} ${state}, agent ${m.agent}, spent ${amount(m.spent)} in ${m.nonce} payments, ends ${ends}`);
      console.log(`      policy ${Buffer.from(m.commitment).toString("hex")} (commitment only, the policy stays private)`);
    }
    return;
  }
  console.log("usage: npm run agent -- fetch <url> | status | copy-payment <url> <tx>");
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(`error: ${(err as Error).message}`);
  process.exitCode = 1;
});
