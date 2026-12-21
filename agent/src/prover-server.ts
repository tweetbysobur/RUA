/**
 * Policy prover, run by the wallet owner. It is the only place the private
 * policy file lives. The agent asks it for a proof for one payment; the
 * prover reads the wallet's state from the chain itself, proves against the
 * policy and returns the proof, or refuses without saying which rule failed.
 * A refusal still tells the agent that this merchant and amount are not
 * allowed, so repeated requests can reveal part of the policy. The rate
 * limit below slows that down.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { env, fromRoot } from "./config.js";
import { PolicyRefusal, proveWithZkpay } from "./proof.js";
import { RuaWallet } from "./wallet.js";

const port = Number(process.env.PROVER_PORT ?? 4030);
const token = Buffer.from(env("PROVER_TOKEN"));
const paths = {
  zkpay: fromRoot(env("ZKPAY_BIN")),
  provingKey: fromRoot(env("PROVING_KEY_PATH")),
  policy: fromRoot(env("POLICY_PATH")),
};
const wallet = await RuaWallet.readOnly(env("WALLET_ID"));

/** At most this many proof requests per minute, to slow down probing. */
const LIMIT_PER_MINUTE = 20;
let windowStart = Date.now();
let requests = 0;

/** One proof at a time: each is for the wallet's current payment slot. */
let queue: Promise<unknown> = Promise.resolve();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function authorized(req: IncomingMessage): boolean {
  const given = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer /, ""));
  return given.length === token.length && timingSafeEqual(given, token);
}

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
  if (req.method !== "POST" || req.url !== "/prove") return send(res, 404, { error: "not found" });
  if (!authorized(req)) return send(res, 401, { error: "unauthorized" });

  if (Date.now() - windowStart > 60_000) {
    windowStart = Date.now();
    requests = 0;
  }
  if (++requests > LIMIT_PER_MINUTE) return send(res, 429, { error: "too many requests" });

  const body = (await readJson(req)) as { merchant?: unknown; amount?: unknown } | null;
  if (!body || typeof body !== "object") return send(res, 400, { error: "body must be a small JSON object" });
  const merchant = String(body.merchant ?? "");
  const amountText = String(body.amount ?? "");
  if (!StrKey.isValidEd25519PublicKey(merchant) && !StrKey.isValidContract(merchant)) {
    return send(res, 400, { error: "merchant is not a Stellar address" });
  }
  if (!/^[1-9][0-9]{0,19}$/.test(amountText)) return send(res, 400, { error: "amount must be a positive integer" });
  const amount = BigInt(amountText);

  const job = queue.then(async () => {
    const status = await wallet.status();
    if (status.paused) return send(res, 409, { error: "wallet is paused by its owner" });
    try {
      const proof = await proveWithZkpay(paths, merchant, amount, BigInt(status.spent_today), BigInt(status.nonce));
      console.log(`proved payment #${status.nonce}: ${amount} to ${merchant}`);
      send(res, 200, proof);
    } catch (err) {
      if (err instanceof PolicyRefusal) {
        // The reason stays here, with the owner.
        console.log(`refused ${amount} to ${merchant}: ${err.message}`);
        return send(res, 403, { error: "refused by the owner's policy" });
      }
      throw err;
    }
  });
  queue = job.catch(() => {});
  await job;
}

createServer((req, res) => {
  handle(req, res).catch((err) => send(res, 500, { error: (err as Error).message }));
}).listen(port, "127.0.0.1", () => {
  console.log(`policy prover for wallet ${env("WALLET_ID")} on http://127.0.0.1:${port}`);
});
