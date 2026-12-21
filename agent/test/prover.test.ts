import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { PolicyRefusal, type SpendProof } from "../src/proof.js";
import { type MandateState, type OwnerEvent, type ProverConfig, ProverCore, sha256Hex } from "../src/prover-core.js";

const SHOP = Keypair.random().publicKey();
const STRANGER = Keypair.random().publicKey();
const NOW = 1_800_000_000;

const config: ProverConfig = {
  network: "testnet",
  wallet: "C".padEnd(56, "A"),
  mandates: { "1": "mandates/one.json", "2": "mandates/two.json" },
  tokens: [
    { name: "agent-a", sha256: sha256Hex("token-a"), mandates: [1], perMinute: 10, refusals: { max: 3, windowMinutes: 60 }, lockMinutes: 60 },
    { name: "agent-b", sha256: sha256Hex("token-b"), mandates: [2], perMinute: 2, refusals: { max: 5, windowMinutes: 60 }, lockMinutes: 60 },
  ],
  adminTokenSha256: sha256Hex("owner-admin"),
};

const active: MandateState = { status: 0, validFrom: BigInt(NOW - 10), validUntil: BigInt(NOW + 7200), spent: 0n, nonce: 4n, commitment: "aa", walletPaused: false };
const proof = { proof: { a: "", b: "", c: "" }, commitment: "aa", context: "", merchant_id: "", amount: "1", spent: "0", nonce: "4" } as SpendProof;

function prover(state: Partial<MandateState> = {}) {
  let now = NOW;
  const events: OwnerEvent[] = [];
  const core = new ProverCore(
    config,
    {
      readMandate: async () => ({ ...active, ...state }),
      commitmentOf: async () => "aa",
      prove: async (_p, _m, merchant, amount, spent, nonce) => {
        assert.equal(spent, active.spent);
        assert.equal(nonce, active.nonce);
        if (merchant !== SHOP) throw new PolicyRefusal("merchant is not on the approved list");
        if (amount > 5n) throw new PolicyRefusal("amount is over the per-payment limit");
        return proof;
      },
      now: () => now,
    },
    (e) => events.push(e),
  );
  return { core, events, tick: (s: number) => (now += s) };
}

const ask = (core: ProverCore, token: string, mandate: number, merchant: string, amount: string) => core.request(token, { mandate, merchant, amount });

test("a scoped token gets a proof for its own mandate", async () => {
  const { core } = prover();
  assert.deepEqual(await ask(core, "token-a", 1, SHOP, "5"), { status: 200, body: proof });
});

test("an unknown token, or a token for another mandate, gets nothing", async () => {
  const { core } = prover();
  assert.equal((await ask(core, "nope", 1, SHOP, "1")).status, 401);
  assert.deepEqual(await ask(core, "token-a", 2, SHOP, "1"), { status: 403, body: { error: "refused" } });
});

test("refusals never say which rule failed, and the owner sees the reason", async () => {
  const { core, events } = prover();
  const merchantFail = await ask(core, "token-a", 1, STRANGER, "1");
  const amountFail = await ask(core, "token-a", 1, SHOP, "6");
  assert.deepEqual(merchantFail, amountFail);
  assert.deepEqual(merchantFail, { status: 403, body: { error: "refused" } });
  assert.deepEqual(
    events.filter((e) => e.kind === "refused").map((e) => e.reason),
    ["merchant is not on the approved list", "amount is over the per-payment limit"],
  );
});

test("too many refusals lock the token, and the lock ends", async () => {
  const { core, events, tick } = prover();
  for (let i = 0; i < 3; i++) await ask(core, "token-a", 1, STRANGER, "1");
  assert.ok(events.some((e) => e.kind === "locked"));
  assert.deepEqual(await ask(core, "token-a", 1, SHOP, "1"), { status: 423, body: { error: "locked" } });
  // Other agents are not affected.
  assert.equal((await ask(core, "token-b", 2, SHOP, "1")).status, 200);
  tick(3600);
  assert.equal((await ask(core, "token-a", 1, SHOP, "1")).status, 200);
});

test("each token has its own rate limit", async () => {
  const { core, tick } = prover();
  assert.equal((await ask(core, "token-b", 2, SHOP, "1")).status, 200);
  assert.equal((await ask(core, "token-b", 2, SHOP, "1")).status, 200);
  assert.equal((await ask(core, "token-b", 2, SHOP, "1")).status, 429);
  assert.equal((await ask(core, "token-a", 1, SHOP, "1")).status, 200);
  tick(60);
  assert.equal((await ask(core, "token-b", 2, SHOP, "1")).status, 200);
});

test("inactive mandates and a stale policy file get no proof", async () => {
  for (const state of [{ status: 1 }, { status: 2 }, { walletPaused: true }, { validUntil: BigInt(NOW) }, { validFrom: BigInt(NOW + 1) }]) {
    assert.deepEqual(await ask(prover(state).core, "token-a", 1, SHOP, "1"), { status: 409, body: { error: "mandate not active" } });
  }
  const stale = prover({ commitment: "bb" });
  assert.deepEqual(await ask(stale.core, "token-a", 1, SHOP, "1"), { status: 503, body: { error: "prover unavailable" } });
  assert.match(stale.events.at(-1)?.reason ?? "", /does not match/);
});

test("bad input is refused before anything else", async () => {
  const { core } = prover();
  for (const [m, merchant, amount] of [[0, SHOP, "1"], [1, "nope", "1"], [1, SHOP, "0"], [1, SHOP, "1.5"], [1, SHOP, "18446744073709551616"]] as const) {
    assert.equal((await ask(core, "token-a", m, merchant, amount)).status, 400);
  }
});

test("only the admin token reads owner events", () => {
  const { core } = prover();
  assert.equal(core.isAdmin("owner-admin"), true);
  assert.equal(core.isAdmin("token-a"), false);
  assert.equal(core.isAdmin(""), false);
});
