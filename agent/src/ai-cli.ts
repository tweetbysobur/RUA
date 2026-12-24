/** Runs the AI agent: npm run ai -- "task" */
import { existsSync } from "node:fs";
import { fetchListed, loadAgentPolicy } from "./agent-policy.js";
import { payAndFetch } from "./agent.js";
import { chatModel, modelSettings, runTask } from "./ai.js";
import { env, fromRoot } from "./config.js";

const SHOP = "http://localhost:4021";
const TASK = "Tell me the latest Stellar testnet ledger number, the median Soroban inclusion fee, and what the full network report says.";

async function main() {
  const file = fromRoot("agent/ai.env");
  if (existsSync(file)) process.loadEnvFile(file);
  const settings = modelSettings(process.env);
  const task = process.argv.slice(2).join(" ").trim() || TASK;
  const log = (line: string) => console.log(`agent: ${line}`);
  console.log(`model: ${settings.model}`);
  console.log(`task:  ${task}`);
  const { answer, purchases } = await runTask(
    task,
    chatModel(settings),
    {
      async catalog() {
        const { res } = await fetchListed(loadAgentPolicy(fromRoot(env("AGENT_POLICY"))), `${SHOP}/catalog`);
        if (!res.ok) throw new Error(`the shop's price list answered ${res.status}`);
        return res.text();
      },
      buy: (url) => payAndFetch(url, log),
    },
    log,
  );
  console.log("\nWhat happened to the money");
  if (!purchases.length) console.log("  nothing bought, nothing refused");
  for (const p of purchases) console.log(`  ${p.outcome.padEnd(8)} ${p.url}  ${p.outcome === "bought" ? `tx ${p.detail}` : p.detail}`);
  console.log(`\nThe AI's answer\n${answer}`);
}

main().catch((err) => {
  console.error(`error: ${(err as Error).message}`);
  process.exitCode = 1;
});
