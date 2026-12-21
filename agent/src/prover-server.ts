/**
 * Policy prover, run by the wallet owner. It is the only place the private
 * mandate policies live. An agent asks it for a proof for one payment under
 * one mandate; the prover reads the mandate from the chain itself, proves
 * against the policy and returns the proof, or refuses without saying which
 * rule failed. A refusal still tells the agent that this merchant and amount
 * are not allowed, so each token has a refusal budget and is locked when it
 * runs out. The owner sees every reason on the admin endpoint and in the log.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { env, fromRoot, network } from "./config.js";
import { TESTNET_PASSPHRASE } from "./payment.js";
import { commitmentOf, proveWithZkpay } from "./proof.js";
import { type OwnerEvent, type ProverConfig, ProverCore } from "./prover-core.js";
import { RuaWallet } from "./wallet.js";

const { networkPassphrase } = network();
if (networkPassphrase !== TESTNET_PASSPHRASE) throw new Error("the RUA prover runs on Stellar testnet only");

const config = JSON.parse(readFileSync(fromRoot(env("PROVER_CONFIG")), "utf8")) as ProverConfig;
if (config.network !== "testnet") throw new Error("prover config must say network: testnet");
const port = Number(process.env.PROVER_PORT ?? 4030);
const dashboardOrigin = process.env.DASHBOARD_ORIGIN ?? "http://localhost:5173";
const zkpay = fromRoot(env("ZKPAY_BIN"));
const provingKey = fromRoot(env("PROVING_KEY_PATH"));
const wallet = await RuaWallet.readOnly(config.wallet);

mkdirSync(fromRoot(".rua"), { recursive: true });
const eventLog = fromRoot(".rua/prover-events.jsonl");
const logEvent = (e: OwnerEvent) => {
  appendFileSync(eventLog, JSON.stringify(e) + "\n", { mode: 0o600 });
  // The reason goes to the owner's log only.
  console.log(`${e.kind}${e.mandate ? ` mandate ${e.mandate}` : ""}${e.amount ? ` ${e.amount} to ${e.merchant}` : ""} [${e.token}]${e.reason ? `: ${e.reason}` : ""}`);
};

const core = new ProverCore(
  config,
  {
    async readMandate(id) {
      try {
        const [m, s] = await Promise.all([wallet.mandate(id), wallet.status()]);
        return {
          status: m.status,
          validFrom: m.valid_from,
          validUntil: m.valid_until,
          spent: m.spent,
          nonce: m.nonce,
          commitment: Buffer.from(m.commitment).toString("hex"),
          walletPaused: s.paused,
        };
      } catch {
        return null;
      }
    },
    commitmentOf: (policy) => commitmentOf({ zkpay, policy: fromRoot(policy) }),
    prove: (policy, mandate, merchant, amount, spent, nonce) =>
      proveWithZkpay({ zkpay, provingKey, policy: fromRoot(policy) }, { networkPassphrase, wallet: config.wallet, mandate }, merchant, amount, spent, nonce),
    now: () => Math.floor(Date.now() / 1000),
  },
  logEvent,
);

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

const bearer = (req: IncomingMessage) => (req.headers.authorization ?? "").replace(/^Bearer /, "");

/** Request body as JSON, or null when it is too large or not JSON. */
async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/health") return send(res, 200, { ok: true, wallet: config.wallet });

  // Owner-only events for the dashboard on this machine.
  if (path === "/admin/events") {
    const cors = { "access-control-allow-origin": dashboardOrigin, "access-control-allow-headers": "authorization", vary: "origin" };
    if (req.method === "OPTIONS") return send(res, 204, null, { ...cors, "access-control-allow-methods": "GET" });
    if (req.method !== "GET" || !core.isAdmin(bearer(req))) return send(res, 401, { error: "unauthorized" }, cors);
    return send(res, 200, { events: core.events }, cors);
  }

  if (req.method !== "POST" || path !== "/prove") return send(res, 404, { error: "not found" });
  const body = await readJson(req);
  if (!body || typeof body !== "object") return send(res, 400, { error: "body must be a small JSON object" });
  const answer = await core.request(bearer(req), body);
  send(res, answer.status, answer.body);
}

createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(`prover error: ${(err as Error).message}`);
    send(res, 500, { error: "prover error" });
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`policy prover for wallet ${config.wallet} on http://127.0.0.1:${port}, ${config.tokens.length} agent token(s)`);
});
