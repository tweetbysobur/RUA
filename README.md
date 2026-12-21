# RUA

A wallet an AI agent can spend from, with spending limits that are enforced on Stellar and kept private.

The owner decides which merchants the agent may pay, how much per payment and how much per day. Only a commitment to those rules goes on chain. Every payment carries a zero-knowledge proof that it fits the rules, and the wallet contract checks that proof before any money moves. A payment the rules do not allow cannot be proven, so it never reaches the chain.

## Who it is for

Anyone who lets an agent pay for APIs, data or services and wants hard limits the agent cannot talk its way around, without publishing their vendor list or budget for everyone to read.

Plain spending-limit wallets put the limits in contract storage, where anyone can read them. RUA keeps them off chain and still enforces them on chain.

## How a payment works

```
agent ──GET──────────────────────────────▶ merchant API
agent ◀──402 + PAYMENT-REQUIRED (x402 v2, one-time challenge)──┘
        agent picks a secret; reference = sha256(challenge + secret)
agent ──{merchant, amount}──▶ owner's policy prover
        prover reads the wallet's day total and payment counter from the chain,
        proves against the private policy (about 0.6 s), or refuses
agent ◀──proof────────────────┘
agent ──pay(merchant, amount, reference, proof)──▶ RUA wallet
        wallet builds [commitment, merchant id, amount, spent today, payment counter]
        wallet ──verify(proof, inputs)──▶ verifier (BN254 pairing check)
        wallet ──transfer──▶ merchant, emits `paid` with the reference (each reference works once)
agent ──GET + PAYMENT-SIGNATURE (tx hash, challenge, secret)──▶ merchant
        merchant checks sha256(challenge + secret) is the reference in `paid`,
        that the payer runs trusted RUA wallet code and verifier, and the token transfer
agent ◀──200 + PAYMENT-RESPONSE + receipt + data─────┘
```

A transaction hash is public, so it cannot show who paid. The secret can: only the paying agent knows it, so copying a hash from the ledger buys nothing. Every payment also gets a receipt that anyone can re-check on the ledger (`agent/src/receipt.ts`).

The wallet builds every public input from its own state and the call arguments. The payment counter makes each proof good for exactly one payment: it cannot be replayed, saved for later, or used for another merchant, amount or day total. A new policy voids every proof made under the old one.

What the chain sees: the payment itself (merchant and amount, like any Stellar transfer) and the fact that it passed the policy. What stays private: the other approved merchants, the caps, and how close the agent is to them. The agent never sees the policy either: it only gets proofs or a bare refusal from the owner's prover.

## What the circuit proves

Private inputs: up to 8 merchant ids, cap per payment, cap per day, a random salt.
Public inputs: policy commitment, merchant id, amount, amount already spent today, payment counter.

1. Poseidon(policy) equals the commitment stored in the wallet.
2. The merchant id is one of the approved ids (and not zero, so empty slots never match).
3. 0 < amount ≤ cap per payment.
4. spent today + amount ≤ cap per day.

Merchant id is the first 31 bytes of sha256 of the address string. The prover and the contract compute it the same way, and a test checks they agree.

## Where the keys come from

These are testnet keys. Read this before trusting them.

- **Phase 1** is the public Hermez Powers of Tau (`powersOfTau28_hez_final_13.ptau`, BLAKE2b checked against the hash published by snarkjs), built by many independent contributors.
- **Phase 2** is specific to this circuit. Each contributor multiplies delta by fresh randomness and throws it away, and one honest contributor is enough. The two contributions so far came from the builder's own environments (a GitHub Actions run in this repo and the build workspace), so they are not independent. Whoever learned both secrets could forge proofs for this circuit. The record is in `keys/ceremony.json`.
- `zkpay ceremony verify` re-derives the keys from the Powers of Tau and the circuit and checks every contribution with pairings. CI runs it on every push.

Anyone can add a contribution:

```bash
cargo build --release --manifest-path zk/Cargo.toml
zk/target/release/zkpay ceremony contribute --name "your name" --keys keys
```

After a new contribution, redeploy the verifier, since its verification key changes.

## On testnet

Deployed and run by the `testnet demo` workflow on Dec 20, 2026, from commit e085a9e. Main has moved on since (payment references), so `scripts/deploy.sh` deploys the current code fresh.

| | |
| --- | --- |
| Verifier | [`CCR5NAHV3CG2COPD6T3S6FWIFGBMU3VTSZ5HOWGKXCKJI2GN6AJBFDPK`](https://stellar.expert/explorer/testnet/contract/CCR5NAHV3CG2COPD6T3S6FWIFGBMU3VTSZ5HOWGKXCKJI2GN6AJBFDPK) |
| Wallet | [`CDRRG5XKPIWMVAYPM473EDLBKJE6WOQRSW7H6VGDBKJRHNHDZC6EAHNU`](https://stellar.expert/explorer/testnet/contract/CDRRG5XKPIWMVAYPM473EDLBKJE6WOQRSW7H6VGDBKJRHNHDZC6EAHNU) |
| Policy commitment | `059f47163acbe80c378c303ae01134f0e18c56362365dec3f2e7881e71b7f0e1` |
| Payment #0, 0.1 XLM, proof checked on chain | [`92af5927...2301ce17`](https://stellar.expert/explorer/testnet/tx/92af5927116cc61f1376e93b467a0ffea53dc10b92d78aaa195d43252301ce17) |
| Payment #1, 0.2 XLM, proof checked on chain | [`bdc941ee...635455ca`](https://stellar.expert/explorer/testnet/tx/bdc941eec17a1c520ccc85b119a31bd4f779e0c468cfe2b5918f68f1635455ca) |

In the same run the owner's prover refused two payments, a 6 XLM item above the 5 XLM cap and a merchant not on the list, and no transaction was sent for either. The wallet went from 50 XLM to 49.7 XLM.

## Layout

| Path | What it is |
| --- | --- |
| `zk/` | Rust crate and `zkpay` CLI: the spend circuit (arkworks, Groth16 on BN254), policy files, proving, and the key ceremony |
| `keys/` | Proving key, verification key and the ceremony record |
| `contracts/verifier` | Soroban Groth16 verifier. Verification key is fixed at deploy time |
| `contracts/wallet` | Soroban RUA wallet: `pay`, `set_policy`, `set_agent`, `set_paused`, `withdraw`, `status`, `nonce` |
| `agent/` | TypeScript agent that pays x402 402s through the wallet, the owner's policy prover, and a demo merchant that sells live testnet data |
| `web/` | Owner dashboard: balance, spend today, payment history, pause and withdraw with a Stellar wallet |
| `scripts/` | `deploy.sh` (fresh testnet deployment) and `demo.sh` (the agent run) |

## How to run

Needs the Stellar CLI 30+, Rust with the `wasm32v1-none` target, and Node 22.12+.

```bash
rustup target add wasm32v1-none
cargo install --locked stellar-cli
(cd agent && npm ci)

scripts/deploy.sh   # fresh testnet identities, verifier, wallet, private policy, 50 XLM funding
scripts/demo.sh     # starts the owner's prover and two merchants; the agent pays twice, then is refused twice
```

`deploy.sh` writes `agent/owner.env` and `policy.json` for the owner, and `agent/.env` for the agent, which holds no policy, only the prover's address and a token. All three are git-ignored.

The demo runs on localhost. The approved shop sells a live ledger snapshot (0.1 XLM) and fee stats (0.2 XLM), which the agent buys. A 6 XLM report is above the private 5 XLM cap, and the second merchant is not on the approved list. For those two the prover refuses and the agent sends no transaction.

Pieces on their own:

```bash
cd agent
npm run prover                                    # owner's policy prover on 127.0.0.1:4030
npm run merchant                                  # demo merchant on :4021
npm run agent -- fetch http://localhost:4021/fees # pay and fetch
npm run agent -- status                           # balance, spent today, payments, policy commitment
```

Owner dashboard:

```bash
cd web && npm ci && npm run dev   # open the printed URL, paste the wallet ID from deployments/testnet.local.json
```

Connect the owner account in a Stellar wallet (Varial, xBull, Lobstr and others through Stellar Wallets Kit) to pause the agent or withdraw. The dashboard never sees the policy, only its commitment.

### Tests

```bash
cargo test --release --manifest-path zk/Cargo.toml         # circuit, ceremony (keys from a test Powers of Tau, contributions, tampering)
cargo test --release --manifest-path contracts/Cargo.toml  # wallet + verifier with real proofs, no mocks in the proof path
(cd agent && npm test)                                      # x402 messages, merchant challenges, receipts
```

## Limits and honest notes

- **Not audited.** This is hackathon code on testnet. It needs an external audit before it holds real money.
- **The prover token is a key.** Whoever holds the agent's prover token can ask for proofs, though only for payments the policy allows. Change it when you change the agent.
- **Phase 2 contributors are not independent.** Both contributions came from the builder's own environments. Production keys need many contributors who do not know each other.
- **The prover can be probed.** A token holder sees only "refused", never which rule failed, but by trying merchants and amounts it can learn something about the policy over time. The rate limit slows this down without stopping it.
- **Merchant challenges are fixed in code, not yet on testnet.** The contracts listed above were deployed before payment references were added, so they still use the older `pay`. A redeploy is planned. Until then, `scripts/deploy.sh` gives you a fresh copy with the current code.
- **The demo merchant keeps every challenge it issues** (for two days, in `.rua/`). A real merchant would also rate-limit 402s.
- **x402, own scheme.** Messages follow x402 v2, but the scheme is `rua-zk`: the wallet pays by contract call after its proof check, so the merchant verifies the transaction itself instead of using an x402 facilitator.
- Days are UTC days by ledger time. Up to 8 merchants per policy. Amounts up to 2^64 - 1 in the token's smallest unit.

## License

Apache License 2.0. See [LICENSE](LICENSE).
