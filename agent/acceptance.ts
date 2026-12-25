// Testnet acceptance run for a fresh deployment made by scripts/start.sh.
// It walks the whole mandate lifecycle with real transactions and prints every
// hash. Testnet only: it refuses any other network before doing anything.
// Needs OWNER_SECRET (the deploy's rua-owner key) besides agent/.env.
// Run from agent/: node --import tsx acceptance.ts
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { Keypair, contract, rpc } from "@stellar/stellar-sdk";
import { env, fromRoot } from "./src/config.ts";
import { TESTNET_PASSPHRASE } from "./src/constants.ts";
import { HEADER_REQUIRED, HEADER_SIGNATURE, type PaymentRequired, decodeHeader, encodeHeader, paymentReference, selectRequirements } from "./src/payment.ts";
import { PolicyRefusal, type SpendProof, proveWithZkpay } from "./src/proof.ts";
import { FeeTooHigh, RuaWallet } from "./src/wallet.ts";

const PASS = env("NETWORK_PASSPHRASE");
const RPC = env("RPC_URL");
if (PASS !== TESTNET_PASSPHRASE) throw new Error("acceptance runs on testnet only");
const server = new rpc.Server(RPC);
if ((await server.getNetwork()).passphrase !== TESTNET_PASSPHRASE) throw new Error("RPC is not testnet");

const WALLET = env("WALLET_ID");
const TOKEN = env("TOKEN_ID");
const SYMBOL = process.env.TOKEN_SYMBOL ?? "XLM";
const SHOP = env("MERCHANT_PUBLIC");
const STRANGER = env("STRANGER_PUBLIC");
const owner = Keypair.fromSecret(env("OWNER_SECRET"));
const agent = Keypair.fromSecret(env("AGENT_SECRET"));
const ZK = { zkpay: fromRoot("zk/target/release/zkpay"), provingKey: fromRoot("keys/spend.pk") };
const XLM = 10_000_000n;
const now = () => BigInt(Math.floor(Date.now() / 1000));
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

type Row = { id: string; name: string; expected: string; actual: string; result: "PASS" | "FAIL"; tx: string };
const rows: Row[] = [];
const txs: { label: string; hash: string; fee: string; ledger: number }[] = [];
function check(id: string, name: string, expected: string, actual: unknown, pass: boolean, tx = "") {
  rows.push({ id, name, expected, actual: String(actual), result: pass ? "PASS" : "FAIL", tx });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}: expected ${expected}, got ${actual}${tx ? `, tx ${tx}` : ""}`);
}

// ---------- clients and helpers ----------
const clients = new Map<string, contract.Client>();
async function client(kp: Keypair) {
  if (!clients.has(kp.publicKey())) {
    clients.set(kp.publicKey(), await contract.Client.from({ contractId: WALLET, rpcUrl: RPC, networkPassphrase: PASS, publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, PASS) }));
  }
  return clients.get(kp.publicKey()) as contract.Client & Record<string, (args?: unknown) => Promise<contract.AssembledTransaction<unknown>>>;
}
const simError = (tx: contract.AssembledTransaction<unknown>) => (tx.simulation && rpc.Api.isSimulationError(tx.simulation) ? tx.simulation.error : undefined);
const codeOf = (msg: string) => msg.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? (/Error\(Auth/.test(msg) ? "auth" : msg.slice(0, 100));

/** Fee charged and ledger of a confirmed transaction. */
async function receiptOf(hash: string) {
  const t = await server.getTransaction(hash);
  return t.status === rpc.Api.GetTransactionStatus.SUCCESS ? { fee: String(t.resultXdr.feeCharged), ledger: t.ledger } : { fee: "?", ledger: 0 };
}
/** Sign and send an owner-side call. Returns the hash and the return value. */
async function send(label: string, kp: Keypair, fn: string, args?: unknown) {
  const c = await client(kp);
  const tx = await c[fn](args);
  const err = simError(tx);
  if (err) throw new Error(`${label}: refused in simulation, ${codeOf(err)}`);
  const sent = await tx.signAndSend();
  const hash = sent.sendTransactionResponse?.hash ?? "";
  if (sent.getTransactionResponse?.status !== "SUCCESS") throw new Error(`${label}: not confirmed (${hash})`);
  txs.push({ label, hash, ...(await receiptOf(hash)) });
  console.log(`  tx ${label}: ${hash}`);
  return { hash, result: sent.result as unknown };
}
/** Simulate a call and return its contract error code, "ok", or "auth". */
async function sim(kp: Keypair, fn: string, args?: unknown): Promise<string> {
  try {
    const tx = await (await client(kp))[fn](args);
    const err = simError(tx);
    return err ? codeOf(err) : "ok";
  } catch (e) {
    return codeOf((e as Error).message);
  }
}
/** The one result a Result-returning call gives when it is refused. */
async function refusedSend(kp: Keypair, fn: string, args?: unknown): Promise<string> {
  try {
    const tx = await (await client(kp))[fn](args);
    const err = simError(tx);
    if (err) return codeOf(err);
    await tx.signAndSend();
    return "sent";
  } catch (e) {
    return codeOf((e as Error).message);
  }
}

const read = await RuaWallet.readOnly(WALLET);
const status = () => read.status();
const mandate = (id: number) => read.mandate(id);
const balance = async () => (await status()).balance;

function newPolicy(name: string, merchants: string[], limit: bigint, budget: bigint): { path: string; commitment: Buffer } {
  const path = fromRoot(`mandates/acceptance-${name}.json`);
  const out = execFileSync(ZK.zkpay, ["new-policy", ...merchants.flatMap((m) => ["--merchant", m]), "--per-payment-limit", limit.toString(), "--budget", budget.toString(), "--task", `acceptance ${name}`, "--out", path], { encoding: "utf8" });
  return { path, commitment: Buffer.from(out.trim(), "hex") };
}
async function createMandate(label: string, commitment: Buffer, from: bigint, until: bigint): Promise<number> {
  const { result } = await send(label, owner, "create_mandate", { agent: agent.publicKey(), commitment, valid_from: from, valid_until: until });
  const r = result as { unwrap?: () => unknown } | number;
  return Number(typeof r === "object" && r?.unwrap ? r.unwrap() : r);
}
async function prove(id: number, policy: string, merchant: string, amount: bigint, spent?: bigint, nonce?: bigint): Promise<SpendProof> {
  const m = await mandate(id);
  return proveWithZkpay({ ...ZK, policy }, { networkPassphrase: PASS, wallet: WALLET, mandate: id }, merchant, amount, spent ?? m.spent, nonce ?? m.nonce);
}
const proofArg = (p: SpendProof) => ({ a: Buffer.from(p.proof.a, "hex"), b: Buffer.from(p.proof.b, "hex"), c: Buffer.from(p.proof.c, "hex") });
const payArgs = (id: number, merchant: string, amount: bigint, p: SpendProof) => ({ mandate_id: id, merchant, amount, reference: randomBytes(32), proof: proofArg(p) });
const agentWallet = await RuaWallet.connect(WALLET, agent);
async function pay(label: string, id: number, merchant: string, amount: bigint, p: SpendProof) {
  const hash = await agentWallet.pay(id, merchant, amount, randomBytes(32), p);
  txs.push({ label, hash, ...(await receiptOf(hash)) });
  console.log(`  tx ${label}: ${hash}`);
  return hash;
}
async function fund(kp: Keypair) {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot: ${r.status}`);
}

const DEMO_POLICY = fromRoot("mandates/demo.json");

// ---------- 1. Budget: pay up to it, then refused ----------
console.log("\n== budget");
const pb = newPolicy("budget", [SHOP], 2_000_000n, 3_000_000n);
const mB = await createMandate(`create mandate (0.2 ${SYMBOL} per payment, 0.3 ${SYMBOL} budget)`, pb.commitment, now() - 60n, now() + 86_400n);
const b1 = await pay(`pay 0.2 ${SYMBOL} under the budget mandate`, mB, SHOP, 2_000_000n, await prove(mB, pb.path, SHOP, 2_000_000n));
const b2 = await pay(`pay 0.1 ${SYMBOL}, reaching the budget`, mB, SHOP, 1_000_000n, await prove(mB, pb.path, SHOP, 1_000_000n));
const afterBudget = await mandate(mB);
check("B-01", "Spent reaches the budget exactly", `0.3 ${SYMBOL} in 2 payments`, `${afterBudget.spent} stroops in ${afterBudget.nonce} payments`, afterBudget.spent === 3_000_000n && afterBudget.nonce === 2n, `${b1}, ${b2}`);
const overBudget = await prove(mB, pb.path, SHOP, 1_000_000n).then(() => "proof made", (e) => (e instanceof PolicyRefusal ? `refused: ${e.message}` : `error: ${(e as Error).message}`));
check("B-02", "A payment past the budget cannot be proven", "refused, over budget", overBudget, /refused.*budget/.test(overBudget));
const forged = newPolicy("forged", [SHOP, STRANGER], 50n * XLM, 100n * XLM);
const forgedProof = await prove(mB, forged.path, SHOP, 1_000_000n);
const forgedCode = await sim(agent, "pay", payArgs(mB, SHOP, 1_000_000n, forgedProof));
check("B-03", "A proof under a bigger made-up policy is rejected by the wallet", "Error #3 ProofRejected", `#${forgedCode}`, forgedCode === "3");

// ---------- 2. Wallet pause ----------
console.log("\n== wallet pause");
const pPause = await prove(1, DEMO_POLICY, SHOP, 1_000_000n);
const paused = await send("owner pauses all agent payments", owner, "set_paused", { paused: true });
const whilePaused = await sim(agent, "pay", payArgs(1, SHOP, 1_000_000n, pPause));
check("P-01", "No payment while the wallet is paused", "Error #1 Paused", `#${whilePaused}`, whilePaused === "1", paused.hash);
const resumed = await send("owner resumes agent payments", owner, "set_paused", { paused: false });
const afterResume = await pay(`pay 0.1 ${SYMBOL} after resume`, 1, SHOP, 1_000_000n, pPause);
check("P-02", "The same proof pays once the wallet is resumed", "payment lands", "landed", true, `${resumed.hash}, ${afterResume}`);

// ---------- 3. Mandate pause, revoke, terminal states ----------
console.log("\n== mandate pause and revoke");
const pM = await prove(1, DEMO_POLICY, SHOP, 1_000_000n);
const mPaused = await send("owner pauses mandate 1", owner, "set_mandate_status", { id: 1, status: 1 });
const whileMPaused = await sim(agent, "pay", payArgs(1, SHOP, 1_000_000n, pM));
check("M-01", "No payment while the mandate is paused", "Error #8 MandateInactive", `#${whileMPaused}`, whileMPaused === "8", mPaused.hash);
const mResumed = await send("owner resumes mandate 1", owner, "set_mandate_status", { id: 1, status: 0 });
check("M-02", "Mandate 1 is active again", "Active", (await mandate(1)).status === 0 ? "Active" : "not active", (await mandate(1)).status === 0, mResumed.hash);
const revoked = await send("owner revokes the budget mandate", owner, "revoke_mandate", { id: mB });
const afterRevoke = await sim(agent, "pay", payArgs(mB, SHOP, 1_000_000n, forgedProof));
check("M-03", "No payment under a revoked mandate", "Error #8 MandateInactive", `#${afterRevoke}`, afterRevoke === "8", revoked.hash);
const reopen = await sim(owner, "set_mandate_status", { id: mB, status: 0 });
check("M-04", "A revoked mandate cannot be reopened", "Error #12 BadTransition", `#${reopen}`, reopen === "12");

// ---------- 4. Time window: not started, expiry, complete ----------
console.log("\n== time window");
const pw = newPolicy("window", [SHOP], XLM, 2n * XLM);
const mLater = await createMandate("create a mandate that starts in an hour", pw.commitment, now() + 3_600n, now() + 7_200n);
const early = await sim(agent, "pay", payArgs(mLater, SHOP, 1_000_000n, await prove(mLater, pw.path, SHOP, 1_000_000n)));
check("T-01", "No payment before the mandate starts", "Error #9 MandateNotStarted", `#${early}`, early === "9");
const completed = await send("owner marks the later mandate complete", owner, "complete_mandate", { id: mLater });
check("T-02", "Completed mandate is final", "Completed", ["Active", "Paused", "Revoked", "Completed"][(await mandate(mLater)).status], (await mandate(mLater)).status === 3, completed.hash);
const mShort = await createMandate("create a mandate that ends in 90 seconds", pw.commitment, now() - 60n, now() + 90n);
const inWindow = await pay(`pay 0.1 ${SYMBOL} inside the short window`, mShort, SHOP, 1_000_000n, await prove(mShort, pw.path, SHOP, 1_000_000n));
check("T-03", "Payment inside the window lands", "lands", "landed", true, inWindow);
const pLate = await prove(mShort, pw.path, SHOP, 1_000_000n);
let expired = "";
for (let i = 0; i < 30 && expired !== "10"; i++) {
  await sleep(10);
  expired = await sim(agent, "pay", payArgs(mShort, SHOP, 1_000_000n, pLate));
}
check("T-04", "Payment after the window is refused", "Error #10 MandateExpired", `#${expired}`, expired === "10");

// ---------- 5. Policy replacement ----------
console.log("\n== policy replacement");
const pr1 = newPolicy("replace-old", [SHOP], XLM, 2n * XLM);
const pr2 = newPolicy("replace-new", [SHOP], XLM, 2n * XLM);
const mR = await createMandate("create a mandate to replace its policy", pr1.commitment, now() - 60n, now() + 86_400n);
const oldProof = await prove(mR, pr1.path, SHOP, 1_000_000n);
const replaced = await send("owner replaces the mandate's policy", owner, "replace_mandate_policy", { id: mR, commitment: pr2.commitment });
const stale = await sim(agent, "pay", payArgs(mR, SHOP, 1_000_000n, oldProof));
check("R-01", "A proof under the old policy is rejected", "Error #3 ProofRejected", `#${stale}`, stale === "3", replaced.hash);
const underNew = await pay(`pay 0.1 ${SYMBOL} under the new policy`, mR, SHOP, 1_000_000n, await prove(mR, pr2.path, SHOP, 1_000_000n));
check("R-02", "A proof under the new policy pays", "lands", "landed", true, underNew);

// ---------- 6. Fee cap ----------
console.log("\n== fee cap");
const capped = await RuaWallet.connect(WALLET, agent, 100n);
const nonceBefore = (await mandate(1)).nonce;
const capResult = await capped.pay(1, SHOP, 1_000_000n, randomBytes(32), await prove(1, DEMO_POLICY, SHOP, 1_000_000n)).then(
  (h) => `sent ${h}`,
  (e) => (e instanceof FeeTooHigh ? `refused: ${e.message}` : `error: ${(e as Error).message}`),
);
check("F-01", "An agent with a 100 stroop fee cap refuses to send", "refused before signing, nothing sent", capResult, capResult.startsWith("refused") && (await mandate(1)).nonce === nonceBefore);

// ---------- 7. Live merchant: duplicate redemption ----------
console.log("\n== live merchant redemption");
const port = 4031;
const merchantProc = spawn("node", ["--import", "tsx", "src/merchant.ts"], { env: { ...process.env, MERCHANT_PORT: String(port) }, stdio: ["ignore", "ignore", "inherit"] });
try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://localhost:${port}/health`).then((r) => r.ok, () => false)) break;
    await sleep(0.2);
  }
  const url = `http://localhost:${port}/network`;
  const first = await fetch(url);
  const required = decodeHeader<PaymentRequired>(first.headers.get(HEADER_REQUIRED) ?? "");
  const reqs = selectRequirements(required, TOKEN);
  const challenge = (reqs.extra as { challenge: string }).challenge;
  const secret = randomBytes(32).toString("hex");
  const p = await prove(1, DEMO_POLICY, reqs.payTo, BigInt(reqs.amount));
  const hash = await agentWallet.pay(1, reqs.payTo, BigInt(reqs.amount), paymentReference(challenge, secret), p);
  txs.push({ label: `pay the live merchant 0.1 ${SYMBOL}`, hash, ...(await receiptOf(hash)) });
  console.log(`  tx pay the live merchant: ${hash}`);
  const present = (s: string, c = challenge) => fetch(url, { headers: { [HEADER_SIGNATURE]: encodeHeader({ x402Version: 2, resource: required.resource, accepted: reqs, payload: { transaction: hash, challenge: c, secret: s } }) } });
  const payer = await present(secret);
  check("H-01", "The payer is served", "200", payer.status, payer.status === 200, hash);
  const again = await present(secret);
  check("H-02", "The payer can fetch again with the same secret", "200", again.status, again.status === 200);
  const other = await present(randomBytes(32).toString("hex"));
  check("H-03", "Someone else presenting the same transaction and challenge is refused", "402", other.status, other.status === 402);
  const ownChallenge = selectRequirements(decodeHeader<PaymentRequired>((await fetch(url)).headers.get(HEADER_REQUIRED) ?? ""), TOKEN);
  const copied = await present(randomBytes(32).toString("hex"), (ownChallenge.extra as { challenge: string }).challenge);
  check("H-04", "A copied transaction hash with the copier's own challenge is refused", "402", copied.status, copied.status === 402);
} finally {
  merchantProc.kill();
}

// ---------- 8. Withdraw ----------
console.log("\n== withdraw");
const before = await balance();
const withdrawn = await send(`owner withdraws 1 ${SYMBOL}`, owner, "withdraw", { to: owner.publicKey(), amount: XLM });
const after = await balance();
check("W-01", `Owner withdraws 1 ${SYMBOL}`, `${before - XLM}`, `${after}`, after === before - XLM, withdrawn.hash);
const agentWithdraw = await refusedSend(agent, "withdraw", { to: agent.publicKey(), amount: XLM });
check("W-02", "Agent cannot withdraw", "refused, needs the owner's signature", agentWithdraw, agentWithdraw !== "sent");

// ---------- 9. Owner change ----------
console.log("\n== owner change");
const next = Keypair.random();
await fund(next);
const proposed = await send("owner proposes a new owner", owner, "propose_owner", { new_owner: next.publicKey() });
check("O-01", "New owner is pending, not yet owner", "pending", (await status()).pending_owner === next.publicKey() ? "pending" : "not pending", (await status()).pending_owner === next.publicKey(), proposed.hash);
const accepted = await send("new owner accepts", next, "accept_owner");
check("O-02", "Ownership moves only when the new owner accepts", next.publicKey(), (await status()).owner, (await status()).owner === next.publicKey(), accepted.hash);
const oldOwnerTry = await refusedSend(owner, "set_paused", { paused: true });
check("O-03", "The old owner can no longer act", "refused", oldOwnerTry, oldOwnerTry !== "sent");
const back = await send("new owner proposes the original owner back", next, "propose_owner", { new_owner: owner.publicKey() });
const backAccepted = await send("original owner accepts", owner, "accept_owner");
check("O-04", "Ownership returns the same way", owner.publicKey(), (await status()).owner, (await status()).owner === owner.publicKey(), `${back.hash}, ${backAccepted.hash}`);

// ---------- 10. Recovery ----------
console.log("\n== recovery");
const rec = Keypair.random();
await fund(rec);
const set = await send("owner sets a recovery address, 10 minute delay", owner, "set_recovery", { recovery: rec.publicKey(), delay: 600n });
const start1 = await send("recovery address starts a takeover", rec, "start_recovery", { new_owner: rec.publicKey() });
const s1 = await status();
check("V-01", "Starting recovery pauses the wallet and sets a delay", "paused, finish time 10 minutes out", `paused ${s1.paused}, finish at ${s1.recovery_eta}`, s1.paused && s1.recovery_eta > now(), `${set.hash}, ${start1.hash}`);
const cancelled = await send("owner cancels the takeover", owner, "cancel_recovery");
check("V-02", "Owner cancels within the delay", "no recovery pending", (await status()).recovery_eta === 0n ? "none pending" : "still pending", (await status()).recovery_eta === 0n, cancelled.hash);
const start2 = await send("recovery address starts again", rec, "start_recovery", { new_owner: rec.publicKey() });
const tooEarly = await sim(rec, "finish_recovery");
check("V-03", "Recovery cannot finish before the delay", "Error #14 RecoveryNotReady", `#${tooEarly}`, tooEarly === "14", start2.hash);
const eta = (await status()).recovery_eta;
console.log(`  waiting for the recovery delay, until ${new Date(Number(eta) * 1000).toISOString()}`);
let finished: { hash: string } | undefined;
for (let i = 0; i < 40 && !finished; i++) {
  await sleep(i === 0 ? Math.max(1, Number(eta - now()) + 15) : 15);
  if ((await sim(rec, "finish_recovery")) === "ok") finished = await send("recovery finishes after the delay", rec, "finish_recovery");
}
check("V-04", "Recovery finishes after the delay", rec.publicKey(), (await status()).owner, (await status()).owner === rec.publicKey(), finished?.hash ?? "");
const handBack = await send("recovered owner proposes the original owner back", rec, "propose_owner", { new_owner: owner.publicKey() });
const handBackAccepted = await send("original owner accepts", owner, "accept_owner");
const unpaused = await send("owner resumes payments", owner, "set_paused", { paused: false });
// The recovery key above exists only in this run, so it must not stay on the wallet.
const removed = await send("owner removes the test recovery address", owner, "set_recovery", { recovery: undefined, delay: 0n });
const final = await status();
check("V-05", "Wallet ends with the original owner, running, no recovery address", "original owner, not paused, none", `${final.owner === owner.publicKey() ? "original owner" : final.owner}, paused ${final.paused}, ${final.recovery ?? "none"}`, final.owner === owner.publicKey() && !final.paused && !final.recovery, `${handBack.hash}, ${handBackAccepted.hash}, ${unpaused.hash}, ${removed.hash}`);

// ---------- 11. Fees ----------
const agentFees = txs.filter((t) => t.label.startsWith("pay")).map((t) => BigInt(t.fee === "?" ? "0" : t.fee));
const maxFee = agentFees.reduce((a, b) => (b > a ? b : a), 0n);
check("F-02", "Every agent payment cost under 1 XLM in fees", "under 10000000 stroops", `highest ${maxFee} stroops over ${agentFees.length} payments`, maxFee > 0n && maxFee < XLM);

// ---------- report ----------
const passed = rows.filter((r) => r.result === "PASS").length;
const md = [
  `## Acceptance on ${WALLET}`,
  "",
  `${passed} of ${rows.length} checks passed.`,
  "",
  "| ID | Check | Expected | Actual | Result | Tx |",
  "| --- | --- | --- | --- | --- | --- |",
  ...rows.map((r) => `| ${r.id} | ${r.name} | ${r.expected} | ${r.actual.replace(/\|/g, "/")} | ${r.result} | ${r.tx} |`),
  "",
  "## Transactions",
  "",
  "| Step | Hash | Ledger | Fee (stroops) |",
  "| --- | --- | --- | --- |",
  ...txs.map((t) => `| ${t.label} | ${t.hash} | ${t.ledger} | ${t.fee} |`),
].join("\n");
writeFileSync(fromRoot("acceptance.md"), md);
// The same results for tools. Public values only: no key, token or policy.
const run = { network: PASS, commit: process.env.GITHUB_SHA ?? "", ciRun: process.env.GITHUB_RUN_ID ?? "", wallet: WALLET, token: TOKEN };
writeFileSync(fromRoot("acceptance.json"), JSON.stringify({ ...run, passed, total: rows.length, checks: rows, transactions: txs }, null, 2) + "\n");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
console.log(`\n${passed} of ${rows.length} checks passed`);
process.exit(passed === rows.length ? 0 : 1);
