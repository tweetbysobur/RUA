// Read-only acceptance checks against the live RUA v2 deployment on Stellar
// testnet. Nothing is submitted: every call is a read or a simulation, so no
// funds move and no state changes.
// Run: node --import tsx verify-live.mjs   (env BUILT_WALLET_HASH, BUILT_VERIFIER_HASH)
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import {
  Account, Address, Asset, Contract, Networks, Operation, StrKey, TransactionBuilder,
  humanizeEvents, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { RpcLedger } from "./src/ledger.ts";
import { buildReceipt, verified, verifyReceipt } from "./src/receipt.ts";

const RPC = "https://soroban-testnet.stellar.org";
const PASS = Networks.TESTNET;
const WALLET = "CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW";
const VERIFIER = "CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA";
const TXS = [
  "f9a8d3f2d996e86cdf052ec36523e27de6d4defa6a9bde729663686cece47645",
  "f39e4fa0894a17f0a3ba86e77e99b735ace817c5c271efb6843da1a0db61a084",
];
const STRANGER = "GAV47DGKKSTBOEYNYNCHZNFZKBDWGLPWUW6J5CD74ZA22MZLGUMR6LVT";
const server = new rpc.Server(RPC);
const results = [];
const hex = (b) => Buffer.from(b).toString("hex");

function check(id, name, expected, actual, pass, evidence = "") {
  results.push({ id, name, expected, actual: String(actual), result: pass ? "PASS" : "FAIL", evidence });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}\n     expected: ${expected}\n     actual:   ${actual}${evidence ? `\n     evidence: ${evidence}` : ""}`);
}
function note(id, name, text) {
  results.push({ id, name, expected: "-", actual: text, result: "INFO", evidence: "" });
  console.log(`INFO ${id} ${name}: ${text}`);
}

async function instance(id) {
  const e = await server.getContractData(id, xdr.ScVal.scvLedgerKeyContractInstance(), rpc.Durability.Persistent);
  const inst = e.val.contractData.val.instance;
  const storage = {};
  for (const item of inst.storage ?? []) storage[JSON.stringify(scValToNative(item.key), (_, v) => (typeof v === "bigint" ? v.toString() : v))] = item.val;
  return { wasm: hex(inst.executable.wasmHash.value), storage, lastModified: e.lastModifiedLedgerSeq, liveUntil: e.liveUntilLedgerSeq };
}

/** Simulate a contract call. Returns { ok, value, error, sim }. */
async function sim(contractId, fn, args, { source, authMode, authEntries } = {}) {
  const src = source ?? "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
  let account;
  try {
    account = await server.getAccount(src);
  } catch {
    account = new Account(src, "0");
  }
  const op = Operation.invokeContractFunction({ contract: contractId, function: fn, args, ...(authEntries ? { auth: authEntries } : {}) });
  const tx = new TransactionBuilder(account, { fee: "10000000", networkPassphrase: PASS }).addOperation(op).setTimeout(60).build();
  const s = await server.simulateTransaction(tx, undefined, authMode);
  if (rpc.Api.isSimulationError(s)) return { ok: false, error: s.error, sim: s };
  return { ok: true, value: s.result?.retval ? scValToNative(s.result.retval) : undefined, sim: s };
}
const contractError = (r) => (r.error?.match(/Error\(Contract, #(\d+)\)/) ?? [])[1];

function sourceAuth(contractId, fn, args) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contractId).toScAddress(), functionName: fn, args }),
      ),
      subInvocations: [],
    }),
  });
}

const u256 = (v) => nativeToScVal(typeof v === "bigint" ? v : BigInt(v), { type: "u256" });
const u32 = (v) => nativeToScVal(v, { type: "u32" });
const i128 = (v) => nativeToScVal(BigInt(v), { type: "i128" });
const bytes32 = (b) => xdr.ScVal.scvBytes(Buffer.from(b));
const big = (b) => BigInt("0x" + hex(b));

// ---------- 1. Network and deployed code ----------
const net = await server.getNetwork();
check("D-01", "RPC is Stellar testnet", PASS, net.passphrase, net.passphrase === PASS, RPC);
const health = await server.getHealth();
note("D-00", "RPC ledger range", `${health.oldestLedger} to ${health.latestLedger}`);

const w = await instance(WALLET);
const v = await instance(VERIFIER);
check("D-02", "Wallet code hash matches a build of the deployed commit", process.env.BUILT_WALLET_HASH, w.wasm, w.wasm === process.env.BUILT_WALLET_HASH, `on chain ${w.wasm}`);
check("D-03", "Verifier code hash matches a build of the deployed commit", process.env.BUILT_VERIFIER_HASH, v.wasm, v.wasm === process.env.BUILT_VERIFIER_HASH, `on chain ${v.wasm}`);
const codeTtl = async (h) => {
  const r = await server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, "hex") })));
  return r.entries[0]?.liveUntilLedgerSeq;
};
const mandateEntry = await server.getContractData(WALLET, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Mandate"), nativeToScVal(1, { type: "u32" })]), rpc.Durability.Persistent).catch((e) => ({ liveUntilLedgerSeq: `read failed: ${e.message}` }));
const lives = { "wallet code": await codeTtl(w.wasm), "verifier code": await codeTtl(v.wasm), "mandate 1": mandateEntry.liveUntilLedgerSeq, wallet: w.liveUntil, verifier: v.liveUntil };
const minLive = Math.min(...Object.values(lives).map(Number));
check("D-07", "Wallet, verifier, code and mandate stay live well past judging", "every entry live for 50 days or more", `${JSON.stringify(lives)}, shortest about ${Math.round((minLive - health.latestLedger) * 5 / 86400)} days`, minLive - health.latestLedger > 864_000);
note("D-04", "Instance TTL", `wallet live until ledger ${w.liveUntil}, verifier live until ledger ${v.liveUntil} (latest ${health.latestLedger})`);

const sv = (name) => w.storage[JSON.stringify([name])];
const storedVerifier = Address.fromScVal(sv("Verifier")).toString();
check("D-05", "Wallet points at the deployed verifier", VERIFIER, storedVerifier, storedVerifier === VERIFIER);
const nativeSac = Asset.native().contractId(PASS);
const storedToken = Address.fromScVal(sv("Token")).toString();
check("D-06", "Wallet token is native XLM", nativeSac, storedToken, storedToken === nativeSac);

// Verification key stored in the verifier vs keys/vk.json in the repo.
const vkFile = JSON.parse(readFileSync("../keys/vk.json", "utf8"));
const vkStored = scValToNative(v.storage[JSON.stringify(["Vk"])]);
const vkSame = ["alpha", "beta", "gamma", "delta"].every((k) => hex(vkStored[k]) === vkFile[k]) &&
  vkStored.ic.length === vkFile.ic.length && vkStored.ic.every((p, i) => hex(p) === vkFile.ic[i]);
check("K-01", "Verifier's stored key equals keys/vk.json", "all points equal, 7 input points", `${vkSame ? "equal" : "different"}, ${vkStored.ic.length} input points`, vkSame);
const ic = await sim(VERIFIER, "input_count", []);
check("K-02", "Verifier expects 6 public inputs (circuit v2)", "6", ic.value, ic.value === 6);

// ---------- 2. Wallet and mandate state ----------
const status = (await sim(WALLET, "status", [])).value;
note("S-00", "Wallet status", JSON.stringify(status, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
const m1 = (await sim(WALLET, "mandate", [u32(1)])).value;
note("S-01", "Mandate 1", JSON.stringify(m1, (_, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array || Buffer.isBuffer(x) ? hex(x) : x)));
check("S-02", "Five mandates after the acceptance run, wallet running", "mandates 5, paused false", `mandates ${status.mandates}, paused ${status.paused}`, status.mandates === 5 && status.paused === false);
check("S-03", "No owner change or takeover pending after the run", "pending owner none, eta 0",
  `pending ${status.pending_owner ?? "none"}, recovery address ${status.recovery ?? "none"}, eta ${status.recovery_eta}`,
  !status.pending_owner && BigInt(status.recovery_eta) === 0n);
const m2 = await sim(WALLET, "mandate", [u32(9)]);
check("S-04", "Unknown mandate 9 is refused", "Error #7 NoMandate", m2.ok ? "returned a mandate" : `#${contractError(m2)}`, contractError(m2) === "7");

// ---------- 3. The two live payments ----------
const pays = [];
for (const [i, txHash] of TXS.entries()) {
  const t = await server.getTransaction(txHash);
  const parsed = TransactionBuilder.fromXDR(t.envelopeXdr.toXDR("base64"), PASS);
  const src = parsed.source;
  const call = parsed.operations[0].func.invokeContract;
  const args = call.args;
  const native = args.map((a) => scValToNative(a));
  const res = t.envelopeXdr.v1.tx.ext.sorobanData.resources;
  const p = {
    tx: txHash, status: t.status, ledger: t.ledger, src, fn: call.functionName.toString(),
    contract: Address.fromScAddress(call.contractAddress).toString(), args, mandate: native[0], merchant: native[1],
    amount: BigInt(native[2]), reference: hex(native[3]), proof: args[4],
    fee: String(t.resultXdr.feeCharged), instructions: res.instructions,
    readBytes: res.diskReadBytes, writeBytes: res.writeBytes,
    events: humanizeEvents(t.events.contractEventsXdr.flat()),
  };
  pays.push(p);
  check(`P-0${i + 1}`, `Payment #${i} succeeded as pay() on the live wallet`, "SUCCESS, pay, wallet", `${p.status}, ${p.fn}, ${p.contract}`,
    p.status === "SUCCESS" && p.fn === "pay" && p.contract === WALLET, `tx ${txHash}, ledger ${p.ledger}`);
  check(`P-1${i + 1}`, `Payment #${i} sent by the mandate's agent`, m1.agent, p.src, p.src === m1.agent);
  const feeParts = {};
  (function walk(o, depth) {
    if (!o || typeof o !== "object" || depth > 8) return;
    for (const [k, val] of Object.entries(o)) {
      if (/FeeCharged$/.test(k)) feeParts[k] = String(val);
      else walk(val, depth + 1);
    }
  })(t.resultMetaXdr, 0);
  check(`R-0${i + 1}`, `Payment #${i} fee stays small (storage rent fix)`, "under 1 XLM, rent under 0.01 XLM", `fee ${p.fee} stroops, rent ${feeParts.rentFeeCharged}`, BigInt(p.fee) < 10_000_000n && BigInt(feeParts.rentFeeCharged ?? "0") < 100_000n);
  note(`R-1${i + 1}`, `Payment #${i} resources`, `fee charged ${p.fee} stroops (bid ${parsed.fee}), ${JSON.stringify(feeParts)}, ${p.instructions} CPU instructions, ${p.readBytes} bytes read, ${p.writeBytes} bytes written`);
  const paid = p.events.find((e) => e.contractId === WALLET && e.topics[0] === "paid");
  const transfer = p.events.find((e) => e.contractId === nativeSac && e.topics[0] === "transfer");
  const paidOk = paid && paid.topics[1] === p.merchant && Number(paid.topics[2]) === p.mandate &&
    BigInt(paid.data.amount) === p.amount && hex(paid.data.reference) === p.reference && BigInt(paid.data.nonce) === BigInt(i) &&
    hex(paid.data.commitment) === hex(m1.commitment);
  check(`E-0${i + 1}`, `Payment #${i} paid event matches the call`, "merchant, mandate, amount, reference, nonce, commitment equal", paidOk ? "all equal" : JSON.stringify(paid?.data ?? "no event", (_, x) => (typeof x === "bigint" ? x.toString() : x)), Boolean(paidOk));
  const trOk = transfer && transfer.topics[1] === WALLET && transfer.topics[2] === p.merchant;
  check(`E-1${i + 1}`, `Payment #${i} token transfer wallet to merchant`, `${WALLET} to ${p.merchant}, ${p.amount}`, transfer ? `${transfer.topics[1]} to ${transfer.topics[2]}, ${JSON.stringify(transfer.data, (_, x) => (typeof x === "bigint" ? x.toString() : x))}` : "none", Boolean(trOk));
}

// Accounting across every mandate, from the events RPC holds.
const events = await server.getEvents({ startLedger: Math.max(health.oldestLedger, pays[0].ledger - 200), filters: [{ type: "contract", contractIds: [WALLET] }], limit: 200 });
const evs = events.events.map((e) => ({ name: scValToNative(e.topic[0]), topics: e.topic.map((t) => scValToNative(t)), data: scValToNative(e.value) }));
note("A-00", "Wallet events RPC holds", evs.map((e) => e.name).join(", "));
const paidEvents = evs.filter((e) => e.name === "paid");
let allOk = true;
const perMandate = [];
for (let id = 1; id <= status.mandates; id++) {
  const m = (await sim(WALLET, "mandate", [u32(id)])).value;
  const mine = paidEvents.filter((e) => Number(e.topics[2]) === id);
  const sum = mine.reduce((a, e) => a + BigInt(e.data.amount), 0n);
  const ok = BigInt(m.spent) === sum && BigInt(m.nonce) === BigInt(mine.length);
  allOk &&= ok;
  perMandate.push(`#${id} status ${m.status} spent ${m.spent} in ${m.nonce}, events ${sum} in ${mine.length}`);
}
check("A-01", "Every mandate's spent and counter equal its paid events", "equal for all mandates", perMandate.join("; "), allOk);
const totalPaid = paidEvents.reduce((a, e) => a + BigInt(e.data.amount), 0n);
const withdrawn = evs.filter((e) => e.name === "withdraw").reduce((a, e) => a + BigInt(e.data.amount ?? e.data), 0n);
const bal = await sim(nativeSac, "balance", [Address.fromString(WALLET).toScVal()]);
check("A-03", "Balance is 50 XLM minus payments and withdrawals", String(500000000n - totalPaid - withdrawn), `${bal.value} (paid ${totalPaid}, withdrawn ${withdrawn})`, BigInt(bal.value) === 500000000n - totalPaid - withdrawn);
check("A-04", "status() balance agrees with the token", String(bal.value), String(status.balance), BigInt(status.balance) === BigInt(bal.value));
check("A-06", "Eight payments on chain (2 demo, 6 acceptance)", "8", paidEvents.length, paidEvents.length === 8);

// ---------- 4. Proof binding, checked on the live verifier ----------
const p0 = pays[0];
const ctx1 = (await sim(WALLET, "context", [u32(1)])).value;
const ctx2 = (await sim(WALLET, "context", [u32(2)])).value;
const mid = (await sim(WALLET, "merchant_id", [Address.fromString(p0.merchant).toScVal()])).value;
const midStranger = (await sim(WALLET, "merchant_id", [Address.fromString(STRANGER).toScVal()])).value;
const base = [big(m1.commitment), big(ctx1), big(mid), p0.amount, 0n, 0n];
async function verifyWith(inputs) {
  const r = await sim(VERIFIER, "verify", [p0.proof, xdr.ScVal.scvVec(inputs.map(u256))]);
  return r.ok ? r.value : `error ${r.error?.slice(0, 80)}`;
}
const v0 = await verifyWith(base);
check("Z-01", "Payment #0 proof verifies with its own public inputs", "true", v0, v0 === true);
const mutations = [
  ["Z-02", "different commitment (another policy)", 0, base[0] ^ 1n],
  ["Z-03", "context of mandate 2", 1, big(ctx2)],
  ["Z-04", "unapproved merchant", 2, big(midStranger)],
  ["Z-05", "amount 1 stroop higher", 3, base[3] + 1n],
  ["Z-06", "spent changed", 4, 1n],
  ["Z-07", "counter changed (replay as payment #1)", 5, 1n],
];
for (const [id, label, idx, val] of mutations) {
  const inputs = [...base];
  inputs[idx] = val;
  const r = await verifyWith(inputs);
  check(id, `Same proof is rejected with ${label}`, "false", r, r === false);
}
const over = [...base];
over[0] = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n;
const ro = await verifyWith(over);
check("Z-08", "Input equal to the field modulus is rejected", "false", ro, ro === false);

// ---------- 5. Replay and wrong-input payments on the live wallet (simulated) ----------
const fresh = randomBytes(32);
const payArgs = (o = {}) => [u32(o.mandate ?? 1), Address.fromString(o.merchant ?? p0.merchant).toScVal(), i128(o.amount ?? p0.amount), bytes32(o.reference ?? Buffer.from(p0.reference, "hex")), o.proof ?? p0.proof];
const cases = [
  ["W-01", "Exact replay of payment #0 (same reference and proof)", {}, "6", "ReferenceUsed"],
  ["W-02", "Payment #0 proof with a new reference", { reference: fresh }, "3", "ProofRejected"],
  ["W-03", "Payment #1 proof with a new reference", { reference: fresh, proof: pays[1].proof, amount: pays[1].amount }, "3", "ProofRejected"],
  ["W-04", "Payment #0 proof sent to the unapproved merchant", { reference: fresh, merchant: STRANGER }, "3", "ProofRejected"],
  ["W-05", "Payment #0 proof for a larger amount", { reference: fresh, amount: 60000000n }, "3", "ProofRejected"],
  ["W-06", "Payment under a mandate that does not exist", { mandate: 2, reference: fresh }, "7", "NoMandate"],
  ["W-07", "Zero amount", { reference: fresh, amount: 0n }, "2", "BadAmount"],
];
for (const [id, label, o, code, name] of cases) {
  const r = await sim(WALLET, "pay", payArgs(o), { source: m1.agent });
  check(id, label, `Error #${code} ${name}, nothing moves`, r.ok ? "accepted in simulation" : `#${contractError(r) ?? r.error?.slice(0, 120)}`, contractError(r) === code);
}
const used0 = (await sim(WALLET, "reference_used", [bytes32(Buffer.from(p0.reference, "hex"))])).value;
const usedFresh = (await sim(WALLET, "reference_used", [bytes32(fresh)])).value;
check("W-08", "reference_used view: used reference true, new one false", "true, false", `${used0}, ${usedFresh}`, used0 === true && usedFresh === false);

// ---------- 6. Authorization enforced (simulation with enforced auth) ----------
async function enforced(contractId, fn, args, source) {
  return sim(contractId, fn, args, { source, authMode: "enforce", authEntries: [sourceAuth(contractId, fn, args)] });
}
const replayArgs = payArgs();
const asAgent = await enforced(WALLET, "pay", replayArgs, m1.agent);
check("U-01", "Agent's own call passes the auth check (control)", "auth passes, then Error #6", asAgent.ok ? "accepted" : contractError(asAgent) ? `#${contractError(asAgent)}` : asAgent.error?.slice(0, 160), contractError(asAgent) === "6");
const asOther = await enforced(WALLET, "pay", replayArgs, p0.merchant);
const authFail = (r) => !r.ok && !contractError(r) && /auth/i.test(r.error ?? "");
check("U-02", "Someone other than the agent cannot call pay", "auth error", asOther.ok ? "accepted" : asOther.error?.slice(0, 160), authFail(asOther));
const revokeArgs = [u32(1)];
const revokeByAgent = await enforced(WALLET, "revoke_mandate", revokeArgs, m1.agent);
check("U-03", "Agent cannot revoke its mandate", "auth error", revokeByAgent.ok ? "accepted" : revokeByAgent.error?.slice(0, 160), authFail(revokeByAgent));
const revokeByOwner = await enforced(WALLET, "revoke_mandate", revokeArgs, status.owner);
check("U-04", "Owner can revoke (simulated only, not sent)", "succeeds in simulation", revokeByOwner.ok ? "succeeds" : revokeByOwner.error?.slice(0, 160), revokeByOwner.ok);
const withdrawArgs = [Address.fromString(m1.agent).toScVal(), i128(1)];
const withdrawByAgent = await enforced(WALLET, "withdraw", withdrawArgs, m1.agent);
check("U-05", "Agent cannot withdraw", "auth error", withdrawByAgent.ok ? "accepted" : withdrawByAgent.error?.slice(0, 160), authFail(withdrawByAgent));
const proposeArgs = [Address.fromString(m1.agent).toScVal()];
const proposeByAgent = await enforced(WALLET, "propose_owner", proposeArgs, m1.agent);
check("U-06", "Agent cannot propose a new owner", "auth error", proposeByAgent.ok ? "accepted" : proposeByAgent.error?.slice(0, 160), authFail(proposeByAgent));
const recArgs = [Address.fromString(m1.agent).toScVal()];
const startRec = await enforced(WALLET, "start_recovery", recArgs, m1.agent);
check("U-07", "Only the recovery address can start a takeover", "auth error", startRec.ok ? "accepted" : startRec.error?.slice(0, 160), authFail(startRec));

// ---------- 7. Receipts ----------
const view = new RpcLedger(server);
for (const [i, p] of pays.entries()) {
  const receipt = await buildReceipt(view, { tx: p.tx, merchant: p.merchant, asset: nativeSac, reference: p.reference });
  const trust = { walletWasmHashes: [process.env.BUILT_WALLET_HASH], verifiers: [VERIFIER], passphrase: PASS };
  const checks = await verifyReceipt(receipt, view, trust);
  check(`C-0${i + 1}`, `Receipt for payment #${i} verifies against trusted lists`, "all checks pass", checks.map((c) => `${c.name} ${c.ok ? "ok" : "FAIL"}`).join("; "), verified(checks));
  const wrongTrust = await verifyReceipt(receipt, view, { ...trust, walletWasmHashes: ["00".repeat(32)] });
  check(`C-1${i + 1}`, `Receipt for payment #${i} fails with an untrusted wallet code list`, "fails", verified(wrongTrust) ? "passes" : "fails", !verified(wrongTrust));
  const tampered = await verifyReceipt({ ...receipt, amount: String(BigInt(receipt.amount) + 1n) }, view, trust);
  check(`C-2${i + 1}`, `Receipt for payment #${i} with a changed amount fails`, "fails", verified(tampered) ? "passes" : "fails", !verified(tampered));
  const otherRef = await buildReceipt(view, { tx: p.tx, merchant: p.merchant, asset: nativeSac, reference: hex(createHash("sha256").update(p.reference).digest()) }).then(() => "built", (e) => `refused: ${e.message}`);
  check(`C-3${i + 1}`, `No receipt for payment #${i} under another reference`, "refused", otherRef, otherRef.startsWith("refused"));
}

writeFileSync("verify-live.json", JSON.stringify(results, null, 2));
const fails = results.filter((r) => r.result === "FAIL");
console.log(`\n${results.filter((r) => r.result === "PASS").length} passed, ${fails.length} failed, ${results.filter((r) => r.result === "INFO").length} info`);
