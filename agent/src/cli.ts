import { Keypair } from "@stellar/stellar-sdk";
import { payAndFetch } from "./agent.js";
import { env } from "./config.js";
import { RuaWallet } from "./wallet.js";

const XLM = 10_000_000n;
const xlm = (v: bigint) => `${v / XLM}.${(v % XLM).toString().padStart(7, "0")} XLM`;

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
    console.log(result.body);
    return;
  }
  if (command === "status") {
    const wallet = await RuaWallet.connect(env("WALLET_ID"), Keypair.fromSecret(env("AGENT_SECRET")));
    const s = await wallet.status();
    console.log(`wallet      ${env("WALLET_ID")}`);
    console.log(`owner       ${s.owner}`);
    console.log(`agent       ${s.agent}`);
    console.log(`balance     ${xlm(s.balance)}`);
    console.log(`spent today ${xlm(s.spent_today)}`);
    console.log(`payments    ${s.nonce}`);
    console.log(`paused      ${s.paused ? "yes" : "no"}`);
    console.log(`policy      ${Buffer.from(s.commitment).toString("hex")} (commitment only, the policy stays private)`);
    return;
  }
  console.log("usage: npm run agent -- fetch <url> | status");
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(`error: ${(err as Error).message}`);
  process.exitCode = 1;
});
