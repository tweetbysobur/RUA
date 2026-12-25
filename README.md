# RUA

A wallet an AI agent can spend from, with spending limits that are enforced on Stellar and kept private.

The owner gives each agent a mandate: which merchants it may pay, how much per payment, a total budget and a time window. Only a commitment to those rules goes on chain. Every payment carries a zero-knowledge proof that it fits the mandate, and the wallet contract checks that proof before any money moves. A payment the mandate does not allow cannot be proven, so it never reaches the chain.

## Who it is for

Anyone who lets an agent pay for APIs, data or services and wants hard limits the agent cannot talk its way around, without publishing their vendor list or budget for everyone to read.

Plain spending-limit wallets put the limits in contract storage, where anyone can read them. RUA keeps them off chain and still enforces them on chain.

## How to run

Needs Rust 1.85+ with the `wasm32v1-none` target, Node 22.12+, the Stellar CLI 30+ and curl. The script checks each one, prints the install command for anything missing, and installs nothing itself.

```bash
scripts/start.sh
```

On the first run it creates testnet identities (funded by friendbot), deploys the verifier and a wallet, writes a private demo mandate (shop and cafe approved, 5 XLM per payment, 12 XLM budget, 7 days unless `MANDATE_DAYS` says otherwise), funds the wallet with 50 XLM, then runs the demo below. Later runs reuse that wallet while it still answers on testnet. `--fresh` deploys a new one. `--no-demo` starts the prover and merchants and leaves them running.

It stops unless every setting points at Stellar testnet: the network name, the passphrase, the passphrase in the env files, and the RPC's own answer to `getNetwork`. Ctrl+C stops only what that run started.

The demo, on localhost against testnet:

1. The agent buys a live ledger snapshot (0.1 XLM) from the approved shop. The proof is checked on chain.
2. Someone copies that payment's public transaction hash and tries to use it. The shop refuses.
3. The agent buys fee stats (0.2 XLM).
4. A 6 XLM report is over the private 5 XLM limit. The owner's prover refuses and no transaction is sent.
5. A merchant the agent knows but the mandate does not approve. Refused, nothing sent.
6. A website that is not on the agent's own list. The agent refuses before asking for a proof.

### In testnet USDC

```bash
scripts/start.sh --usdc
```

The same demo with a wallet that holds Circle's testnet USDC, which has no real value. The script adds the trustlines and swaps friendbot XLM for USDC on the testnet exchange. Without `--usdc` the wallet holds XLM. The dashboard reads each wallet's token and labels amounts to match.

### With an AI model doing the shopping

```bash
cp agent/ai.env.example agent/ai.env   # add your model's address, name and API key
scripts/start.sh --ai
```

The model gets a task that needs three items from the shop. It reads the price list, decides what to buy and pays through the wallet. The demo mandate covers the first two. The 6 XLM report is over the private limit, so the owner's prover refuses, nothing is sent, and the model answers with what it has. Any service with OpenAI-style chat completions and tool calls works. To give it your own task while the prover and shop are running: `cd agent && npm run ai -- "your task"`.

The model only chooses what to buy. It never sees a key, a proof or the policy, and nothing it says can raise a limit: the prover and the contract decide. It is the only part of RUA that uses an AI model.

At the end, `start.sh` prints the contract IDs, the mandate, the log folder and the dashboard command:

```bash
cd web && npm install && VITE_WALLET_ID=<wallet> npm run dev
```

## How a payment works

```
agent ──GET──────────────────────────────▶ merchant API
agent ◀──402 + PAYMENT-REQUIRED (x402 v2, one-time challenge)──┘
        agent checks the site and payee are on its own list, under its own ceiling
        agent picks a secret; reference = sha256(challenge + secret)
agent ──{mandate, merchant, amount} + token──▶ owner's policy prover
        prover reads the mandate's spent total and counter from the chain,
        proves against the private policy, or answers a bare "refused"
agent ◀──proof────────────────┘
agent ──pay(mandate, merchant, amount, reference, proof)──▶ RUA wallet
        wallet checks the agent, the mandate's status and window, the reference
        wallet builds [commitment, context, merchant id, amount, spent, counter]
        wallet ──verify(proof, inputs)──▶ verifier (BN254 pairing check)
        wallet ──transfer──▶ merchant, emits `paid` with the reference (each reference works once)
agent ──GET + PAYMENT-SIGNATURE (tx hash, challenge, secret)──▶ merchant
        merchant checks sha256(challenge + secret) is the reference in `paid`,
        that the payer runs trusted RUA wallet code and verifier, and the token transfer
agent ◀──200 + PAYMENT-RESPONSE + receipt + data─────┘
```

A transaction hash is public, so it cannot show who paid. The secret can: only the paying agent knows it, so copying a hash from the ledger buys nothing. Every payment also gets a receipt that anyone can re-check on the ledger, in the dashboard or with `agent/src/receipt.ts`.

The wallet builds every public input from its own state and the call arguments. The context ties a proof to one network, one wallet and one mandate. The counter makes each proof good for exactly one payment: it cannot be replayed, saved for later, or used for another mandate, merchant or amount. A new policy voids every proof made under the old one.

What the chain sees: each payment (merchant and amount, like any Stellar transfer), the mandate it was made under, that mandate's running total, and the fact that it passed the policy. What stays private: the approved merchants, the per-payment limit, the budget and the task. The agent never sees the policy either: it only gets proofs or a bare refusal from the owner's prover.

## Mandates

A mandate is one agent, one policy commitment, a start and an end time, and a status: active, paused, revoked or completed. The wallet keeps each mandate's spent total and payment counter on chain.

The owner can pause and resume a mandate, change its end time, replace its policy, mark it complete or revoke it. Revoked and completed are final. Pausing the whole wallet stops every mandate at once.

The owner can also hand ownership to a new address (the new owner has to accept), and set a recovery address that can take over after a delay if the owner key is lost. Starting recovery pauses the wallet, and the owner can cancel it within the delay, which is at least 10 minutes on this testnet build.

Policies are written on the owner's machine:

```bash
zk/target/release/zkpay new-policy --merchant G... --merchant G... \
  --per-payment-limit 50000000 --budget 120000000 --task "buy testnet data" --out mandates/name.json
```

It prints the commitment, which goes on chain with the mandate. The policy file stays with the owner and the prover.

## What the circuit proves

Private inputs: up to 8 merchant ids, limit per payment, budget, a task hash, a random salt.
Public inputs: policy commitment, context, merchant id, amount, amount already spent under the mandate, payment counter.

1. Poseidon(policy) equals the mandate's commitment.
2. The merchant id is one of the approved ids (and not zero, so empty slots never match).
3. 0 < amount ≤ limit per payment.
4. spent + amount ≤ budget, with every value range-checked to 64 bits.

The circuit has 2,474 constraints. A proof takes about a third of a second on a laptop-class machine.

Merchant id is the first 31 bytes of sha256 of the address string. Context is the first 31 bytes of sha256 over the network id, the wallet address and the mandate id. The prover and the contract compute both the same way, and tests check they agree.

## The owner's prover

The prover holds the policies and the proving key. Agents reach it with a token, stored only as a hash. Each token is limited to named mandates, a number of requests per minute and a number of refusals per hour, after which it is locked. Refusals never say which rule failed. The owner reads refusals and lockouts through an admin token, for example in the dashboard.

## The dashboard

Live at [rua.abdulsobur.xyz](https://rua.abdulsobur.xyz), reading Stellar testnet.

`web/` reads everything from the chain. Open a wallet by its contract ID to see its balance, mandates, payments and changes, check any payment's receipt against the ledger, and see alerts: bursts of payments, payments above an amount you set, a first payment to a new merchant, a mandate spending its budget faster than its time runs (once you load its policy file), recovery started, and prover refusals and lockouts. Alerts only inform. They never stop a payment, which is the contract's job.

Connect the owner account in a Stellar wallet (Freighter, xBull, Lobstr and others through Stellar Wallets Kit) to create and manage mandates, pause, withdraw, and change ownership or recovery. Every action shows a review step, then the wallet prompt, and says done only after the ledger confirms it. The budget behind a mandate stays private: the owner can load their own policy file to see it, and the file never leaves the browser.

## Where the keys come from

These are testnet keys. Read this before trusting them.

- **Phase 1** is the public Hermez Powers of Tau (`powersOfTau28_hez_final_13.ptau`, BLAKE2b checked against the hash published by snarkjs), built by many independent contributors.
- **Phase 2** is specific to this circuit. Each contributor multiplies delta by fresh randomness and throws it away, and one honest contributor is enough. The two contributions to the current keys came from the builder's own environments (a GitHub Actions run in this repo and the build workspace), so they are not independent. Whoever learned both secrets could forge proofs for this circuit. The record is in `keys/ceremony.json`.
- `zkpay ceremony verify` re-derives the keys from the Powers of Tau and the circuit and checks every contribution with pairings. CI runs it on every push.

Anyone can add a contribution:

```bash
cargo build --release --locked --manifest-path zk/Cargo.toml
zk/target/release/zkpay ceremony contribute --name "your name" --keys keys
```

After a new contribution, redeploy the verifier, since its verification key changes.

## On testnet

Deployed on Dec 24, 2026 with `scripts/start.sh --fresh`. This is the wallet the site opens. Mandate 1 runs until 22 February 2027.

| | |
| --- | --- |
| Verifier | [`CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO`](https://stellar.expert/explorer/testnet/contract/CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO) |
| Wallet | [`CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS`](https://stellar.expert/explorer/testnet/contract/CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS) |
| Wallet code (wasm hash) | `0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb` |
| Verifier code (wasm hash) | `8ba5c89c9602f5aac8eeb1b247d68723cabd2c295ec9f24afab17766a8c20e5f` |
| Mandate 1 policy commitment | `260efb63475f24f34f773e30e7f081d39968e266dd08360a4ef541612c6d52d6` |
| Payment #0, 0.1 XLM, proof checked on chain | [`ab9b309c...3ee84c3b`](https://stellar.expert/explorer/testnet/tx/ab9b309ceebe514104e9fdb5110c88277465006bdabef94c50c04af83ee84c3b) |
| Payment #1, 0.2 XLM, proof checked on chain | [`d2b6dce6...2c605810`](https://stellar.expert/explorer/testnet/tx/d2b6dce6cb50efb34accfcaa3b0d0f31522de745eb34c5b7525e60c72c605810) |
| Payment #2, 0.1 XLM, chosen by an AI model | [`81d58827...d36f6c8b`](https://stellar.expert/explorer/testnet/tx/81d58827d36c36e0116be05c00b5780c6f88b972bedb086724b6cd08d36f6c8b) |
| Payment #3, 0.2 XLM, chosen by an AI model | [`51564d5f...8a75bdd3`](https://stellar.expert/explorer/testnet/tx/51564d5f7127c1dd0b6beab803d76c74888d25726e56232326c2ab498a75bdd3) |
| Owner pauses all payments from the dashboard | [`2bc4365d...ebc6e44a`](https://stellar.expert/explorer/testnet/tx/2bc4365dae334f59f5acdb8c8ce6540a7779250aee1556bd7774b0b7ebc6e44a) |
| Owner resumes them | [`07252423...1d477691`](https://stellar.expert/explorer/testnet/tx/072524232d7f9cc6664e4afca05d5cc638d2db92f28f7a64e3d940e61d477691) |
| Owner creates mandate 2 from the dashboard | [`c29459c7...5114ce86`](https://stellar.expert/explorer/testnet/tx/c29459c73d29728e4c51e0613ad61861e2430c42bba81739aad88d805114ce86) |
| Owner revokes it | [`83b41e8d...b704a50c`](https://stellar.expert/explorer/testnet/tx/83b41e8d204ab7f2bdebb7ffaad7cba6c97497b7835c3006919fd2fcb704a50c) |
| Owner withdraws 1 XLM | [`412b91d3...e7ab30eb`](https://stellar.expert/explorer/testnet/tx/412b91d3cfe4f49cc2a98f17610f24e04ca22c39b679c34a885d9735e7ab30eb) |

In payments #2 and #3 an AI model (GLM-5.3) got a task and the shop's price list. It asked for the 6 XLM report first and the owner's prover refused, because the private limit is 5 XLM. It then bought the two items it could and said in its answer what it could not get.

In the scripted demo the shop refused the copied hash of payment #0, the owner's prover refused the 6 XLM item and a merchant the mandate does not approve, and the agent refused a site not on its own list. No transaction was sent for any refusal. The dashboard actions were signed by a script holding the owner's testnet key in place of a wallet extension.

### In testnet USDC

On Dec 25, 2026 the `testnet acceptance` workflow ran the same code with `--usdc`, so the wallet held Circle's testnet USDC. It ran the demo and the whole mandate lifecycle: 32 of 32 checks passed.

| | |
| --- | --- |
| Wallet | [`CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP`](https://stellar.expert/explorer/testnet/contract/CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP) |
| Asset contract | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Payment #0, 0.1 USDC, proof checked on chain | [`80c1310d...7eb06c964`](https://stellar.expert/explorer/testnet/tx/80c1310d20c5e157f4bb4ceb20b810f10edbba3e48f051035b5e98e7eb06c964) |
| Payment #1, 0.2 USDC, proof checked on chain | [`2f1c04d8...895bb1a4`](https://stellar.expert/explorer/testnet/tx/2f1c04d823f9e46926e71598ffcf882de19f8f6984a4798b9aa6db59895bb1a4) |

[Open this wallet on the dashboard](https://rua.abdulsobur.xyz/?wallet=CCKV5R2QQXFOAHKKBWZPYQK2PV3YTM2NV74CIQEYHF53ZLHGQVXGDGJP#/). Its keys were not kept, so it is a record to read and verify.

### Full lifecycle run

On Dec 22, 2026 the `testnet acceptance` workflow deployed the same contract code from commit 4858488 and walked the whole mandate lifecycle with real transactions: 32 of 32 checks passed over 30 transactions.

| | |
| --- | --- |
| Verifier | [`CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA`](https://stellar.expert/explorer/testnet/contract/CBIRMCHGCHVZBZPMRYGU7XD6BON2UB7M2IAXRJDBYQXEUV5JQEAXAAKA) |
| Wallet | [`CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW`](https://stellar.expert/explorer/testnet/contract/CBXABL5PVK6TZO7PLEVBRGQSUUAWFTOIGU2OCK35G2OBCAGRGDZCKGMW) |
| Demo payment #0, 0.1 XLM, proof checked on chain | [`f9a8d3f2...ece47645`](https://stellar.expert/explorer/testnet/tx/f9a8d3f2d996e86cdf052ec36523e27de6d4defa6a9bde729663686cece47645) |
| Demo payment #1, 0.2 XLM, proof checked on chain | [`f39e4fa0...db61a084`](https://stellar.expert/explorer/testnet/tx/f39e4fa0894a17f0a3ba86e77e99b735ace817c5c271efb6843da1a0db61a084) |
| A mandate reaches its 0.3 XLM budget, the next payment cannot be proven | [`8be8618f...797841bb`](https://stellar.expert/explorer/testnet/tx/8be8618fa2ce9a720ad667f33fced3c3ab00a8f9a20ae104107da1f9797841bb) |
| Owner pauses the wallet, payments refused until resumed | [`45ff1bbe...c76acaca`](https://stellar.expert/explorer/testnet/tx/45ff1bbec64b770dee8c9081106ea39cfe3aecc7e970669d22e9998ec76acaca) |
| Owner revokes a mandate, payments under it refused | [`6db4e1f5...537eadbc`](https://stellar.expert/explorer/testnet/tx/6db4e1f589c2167e405e017805342a7e3a655054bc33292b3267bf35537eadbc) |
| Payment inside a 90 second window, refused once it ends | [`e80f97c1...2ab917f6`](https://stellar.expert/explorer/testnet/tx/e80f97c1f312e9b7c2e79a3e624357d458a07bb493bfa483da9343f72ab917f6) |
| Owner replaces a policy, proofs under the old one rejected | [`3b400344...9938f0d7`](https://stellar.expert/explorer/testnet/tx/3b4003447a1d802bc773a91fa45f47ca37c3869de1acd15ee36e692c9938f0d7) |
| Payment the merchant serves only to its payer | [`3f2516d1...e17f3440`](https://stellar.expert/explorer/testnet/tx/3f2516d1d53daad43d0507a10fffe88e1670bb46c8533bee22a1a26be17f3440) |
| Recovery finishes only after its 10 minute delay | [`9e4e39f9...de694fb8`](https://stellar.expert/explorer/testnet/tx/9e4e39f990abf2a075fb304ace5e04813d0c6b4b108d1504fb24ded1de694fb8) |

The keys of that wallet were not kept, so it is a record to read and verify.

What each check covers is in [`docs/testing.md`](docs/testing.md). To run your own wallet, see [`docs/operations.md`](docs/operations.md).

## Layout

| Path | What it is |
| --- | --- |
| `zk/` | Rust crate and `zkpay` CLI: the spend circuit (arkworks, Groth16 on BN254), policy files, proving, and the key ceremony |
| `keys/` | Proving key, verification key and the ceremony record |
| `contracts/verifier` | Soroban Groth16 verifier. Verification key is fixed at deploy time |
| `contracts/wallet` | Soroban RUA wallet: mandates, `pay`, pause, withdraw, ownership and recovery |
| `agent/` | TypeScript agent that pays x402 402s through the wallet, an AI model that shops with it, the owner's policy prover, a demo merchant that sells live testnet data, and receipts |
| `web/` | Owner dashboard |
| `scripts/` | `start.sh` (the one command), `deploy.sh`, `demo.sh`, `extend-ttl.sh` (owner keeps the contracts live), and guard tests for `start.sh` |
| `docs/` | [Docs](docs/README.md): product, architecture, mandate protocol, circuit, receipts, security, dashboard, testing, operations |

`start.sh` writes `agent/.env` and `agent/agent-policy.json` for the agent, and `agent/owner.env`, `prover.json` and `mandates/` for the owner, all git-ignored and readable only by you. The agent's files hold no policy, only the prover's address, its token and the sites it is willing to pay.

Pieces on their own:

```bash
cd agent
npm run prover                                    # owner's policy prover on 127.0.0.1:4030
npm run merchant                                  # demo merchant on :4021
npm run agent -- fetch http://localhost:4021/fees # pay and fetch
npm run agent -- status                           # balance and mandates
npm run ai -- "your task"                         # an AI model shops for a task
```

### Tests

```bash
cargo test --release --locked --manifest-path zk/Cargo.toml         # circuit and key ceremony
cargo test --release --locked --manifest-path contracts/Cargo.toml  # wallet and verifier with real proofs, no mocks in the proof path
(cd agent && npm test)                                               # x402 messages, merchant, receipts, prover, agent list, AI agent
(cd web && npm test)                                                 # routes, alerts, loading rules
scripts/test-start.sh                                                # start.sh refuses anything but testnet, reuses, cleans up
```

CI runs all of these, plus formatting, lints and the key check, on every push.

## Limits and honest notes

- **Not production-ready.** RUA runs on testnet. Do not use it with real money.
- **Testnet keys, contributors not independent.** Both phase 2 contributions came from the builder's own environments. Production keys need many contributors who do not know each other.
- **The prover token is a key.** Whoever holds it can ask for proofs, though only for payments the mandate allows. Change it when you change the agent.
- **The prover can be probed.** A token holder sees only "refused", never which rule failed, but by trying merchants and amounts it can still learn something about the policy over time. The refusal budget and lockout slow this down without stopping it.
- **Spending is public, the budget is not.** Anyone can see each mandate's running total and payment pattern. The budget and merchant list stay private.
- **One owner key.** Recovery helps if it is lost, but if both the owner key and the recovery key are lost, the funds are stuck.
- **The demo merchant keeps every challenge it issues** (for two days, in `.rua/`). A real merchant would also rate-limit 402s.
- **Storage needs upkeep.** Payments never pay to keep the wallet or verifier code alive on chain. The owner runs `scripts/extend-ttl.sh` (start.sh does it once for 30 days), and again after creating a mandate. It covers the wallet, the verifier, their code, the mandates and the wallet's token balance. A payment pays a small rent for its own records and balance. The agent refuses any payment whose network fee is unknown, above 1 XLM, or above `AGENT_MAX_FEE` in stroops.
- **Activity and alerts cover only the recent ledgers public RPC keeps.** Older history needs an indexer.
- **x402, own scheme.** Messages follow x402 v2, but the scheme is `rua-zk`: the wallet pays by contract call after its proof check, so the merchant verifies the transaction itself instead of using an x402 facilitator.
- Up to 8 merchants per policy. Amounts up to 2^64 - 1 in the token's smallest unit.

## License

Apache License 2.0. See [LICENSE](LICENSE).
