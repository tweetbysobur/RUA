# RUA

A wallet an AI agent can spend from, with spending limits that are enforced on Stellar and kept private.

The owner decides which merchants the agent may pay, how much per payment and how much per day. Only a commitment to those rules goes on chain. Every payment carries a zero-knowledge proof that it fits the rules, and the wallet contract checks that proof before any money moves. A payment the rules do not allow cannot be proven, so it never reaches the chain.

## Who it is for

Anyone who lets an agent pay for APIs, data or services and wants hard limits the agent cannot talk its way around, without publishing their vendor list or budget for everyone to read.

Plain spending-limit wallets put the limits in contract storage, where anyone can read them. RUA keeps them off chain and still enforces them on chain.

## How a payment works

```
agent ──GET──────────────▶ merchant API
agent ◀──402 {price, payTo}─┘
agent ──spent_today()────▶ RUA wallet (read)
agent ──zkpay prove──────▶ local proof, about 0.6 s
agent ──pay(merchant, amount, proof)──▶ RUA wallet
        wallet builds [commitment, merchant id, amount, spent today]
        wallet ──verify(proof, inputs)──▶ verifier (BN254 pairing check)
        wallet ──transfer──▶ merchant, emits `paid`
agent ──GET + X-Payment: <tx hash>──▶ merchant
        merchant checks the token transfer and `paid` event on the ledger
agent ◀──200 data───────────┘
```

The wallet builds the public inputs from its own state and the call arguments. A proof made for one merchant, amount or daily total fails for any other, and a proof made under an old policy fails after the owner changes it.

What the chain sees: the payment itself (merchant and amount, like any Stellar transfer) and the fact that it passed the policy. What stays private: the other approved merchants, the caps, and how close the agent is to them.

## What the circuit proves

Private inputs: up to 8 merchant ids, cap per payment, cap per day, a random salt.
Public inputs: policy commitment, merchant id, amount, amount already spent today.

1. Poseidon(policy) equals the commitment stored in the wallet.
2. The merchant id is one of the approved ids (and not zero, so empty slots never match).
3. 0 < amount ≤ cap per payment.
4. spent today + amount ≤ cap per day.

Merchant id is the first 31 bytes of sha256 of the address string. The prover and the contract compute it the same way, and a test checks they agree.

## On testnet

Deployed and run by the `testnet demo` workflow (Actions tab) on Dec 19, 2026. Anyone can rerun it, or run `scripts/deploy.sh` for a fresh copy.

| | |
| --- | --- |
| Verifier | [`CAK4WDC3MO77J4CSQ4DBQZB7IKP4H6PPKEVI3JRSMW4H5NZUVDNS4WTD`](https://stellar.expert/explorer/testnet/contract/CAK4WDC3MO77J4CSQ4DBQZB7IKP4H6PPKEVI3JRSMW4H5NZUVDNS4WTD) |
| Wallet | [`CBSTYQJ6CD7C7NXHSYDS56TQ4IS25OEHXCEDX6BPC5W2WCSSPU7DDEC2`](https://stellar.expert/explorer/testnet/contract/CBSTYQJ6CD7C7NXHSYDS56TQ4IS25OEHXCEDX6BPC5W2WCSSPU7DDEC2) |
| Policy commitment | `049b6e8870451728b43bb3f907b8c8353a353a64b26956ce06ce6c2e69b2c499` |
| Payment 1, 0.1 XLM, proof checked on chain | [`6ddb83d4...0168c02`](https://stellar.expert/explorer/testnet/tx/6ddb83d4f287f59dfc5def137b8fa057a233943091f95c25cb5e124540168c02) |
| Payment 2, 0.2 XLM, proof checked on chain | [`fd33bd34...585c480c`](https://stellar.expert/explorer/testnet/tx/fd33bd345253ea8ff8841076b8ad5db0788839201136a6f1c9bbbd1f585c480c) |

In the same run the agent was refused twice by its own policy, a 6 XLM item above the 5 XLM cap and a merchant not on the list, and sent no transaction for either. The wallet went from 50 XLM to 49.7 XLM.

## Layout

| Path | What it is |
| --- | --- |
| `zk/` | Rust crate and `zkpay` CLI: the spend circuit (arkworks, Groth16 on BN254), policy files, proving |
| `keys/` | Proving key and verification key for the circuit |
| `contracts/verifier` | Soroban Groth16 verifier. Verification key is fixed at deploy time |
| `contracts/wallet` | Soroban RUA wallet: `pay`, `set_policy`, `set_agent`, `set_paused`, `withdraw`, `status` |
| `agent/` | TypeScript agent that pays 402 responses through the wallet, and a demo merchant that sells live testnet data |
| `web/` | Owner dashboard: balance, spend today, payment history, pause and withdraw with a Stellar wallet |
| `scripts/` | `deploy.sh` (fresh testnet deployment) and `demo.sh` (the agent run) |

## How to run

Needs the Stellar CLI 30+, Rust with the `wasm32v1-none` target, and Node 22.12+.

```bash
rustup target add wasm32v1-none
cargo install --locked stellar-cli
(cd agent && npm ci)

scripts/deploy.sh   # fresh testnet identities, verifier, wallet, private policy, 50 XLM funding
scripts/demo.sh     # agent pays twice inside the policy, then is refused twice
```

`deploy.sh` writes `agent/.env` and `policy.json`. Both are git-ignored: the policy file is the private part and never leaves your machine.

The demo runs two merchants on localhost. The approved shop sells a live ledger snapshot (0.1 XLM) and fee stats (0.2 XLM), which the agent buys. A 6 XLM report is above the private 5 XLM cap, and the second merchant is not on the approved list. For those two the agent gets no proof and sends no transaction.

Agent commands on their own:

```bash
cd agent
npm run merchant                                  # demo merchant on :4021
npm run agent -- fetch http://localhost:4021/fees # pay and fetch
npm run agent -- status                           # balance, spent today, policy commitment
```

Owner dashboard:

```bash
cd web && npm ci && npm run dev   # open the printed URL, paste the wallet ID from deployments/testnet.local.json
```

Connect the owner account in a Stellar wallet (Varial, xBull, Lobstr and others through Stellar Wallets Kit) to pause the agent or withdraw. The dashboard never sees the policy, only its commitment.

### Tests

```bash
cargo test --release --manifest-path zk/Cargo.toml         # circuit: allowed and refused cases, Groth16 round trip
cargo test --release --manifest-path contracts/Cargo.toml  # wallet + verifier with real proofs, no mocks in the proof path
(cd agent && npm test)
```

## Limits and honest notes

- **Trusted setup.** The keys in `keys/` come from a single-party Groth16 setup. Whoever ran it could forge proofs. A production deployment needs a multi-party setup ceremony.
- **Private from the public, not from the agent.** The agent holds the policy file because it has to prove against it. The contract still refuses anything outside the policy, whatever the agent does.
- **The 402 flow** is modeled on x402 but uses its own scheme, `rua-zk`, with the payment transaction hash as the receipt. It does not plug into x402 facilitators yet.
- Days are UTC days by ledger time. Up to 8 merchants per policy. Amounts up to 2^64 - 1 in the token's smallest unit.
- Not audited. Testnet only.

## License

Apache License 2.0. See [LICENSE](LICENSE).
