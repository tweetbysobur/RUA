# Payment challenge and receipts

> Design for RUA v2, written in Phase 1 (21 December 2026) and since built on the v2 branch, except delegation, which was deferred. Where this page and the code differ, the code and the main README are right. Decisions taken while building: the daily cap was dropped for per-mandate budgets, the testnet recovery delay is at least 10 minutes, and mandates are created with the CLI or the dashboard.

## 7. Payment challenge and receipt specification

### 7.1 Why a plain reference is not enough

A reference written on chain is public. If the merchant only matched "reference in event equals challenge I issued", an observer could copy both the hash and the reference. So the reference is a hash lock: the agent picks a secret k and puts ref = sha256(c + k) on chain. Only the payer knows k. The merchant redeems only for a presenter who reveals k.

### 7.2 Messages

402 PAYMENT-REQUIRED, accepts[0] for scheme rua-zk (x402 v2 shape kept)

```json
{
  "scheme": "rua-zk",
  "network": "stellar:testnet",
  "asset": "C...XLM SAC",
  "amount": "1000000",
  "payTo": "G...merchant",
  "maxTimeoutSeconds": 600,
  "extra": {
    "ruaVersion": 2,
    "challenge": "64 hex chars, 32 random bytes",
    "challengeExpiresAt": 1766400000,
    "resource": "/network"
  }
}
```

PAYMENT-SIGNATURE payload

```json
{
  "x402Version": 2,
  "accepted": { "...": "same requirements as offered" },
  "payload": { "transaction": "tx hash", "challenge": "c hex", "secret": "k hex" }
}
```

PAYMENT-RESPONSE: SettleResponse with success, transaction, network, payer (wallet), plus extra.receipt (see the receipt schema above).

### 7.3 Merchant challenge store

One JSON file per merchant (data/merchant-PORT.json), written with write to temp file and rename, so a crash never leaves a half record.

| Field | Meaning |
| --- | --- |
| challenge | 32 random bytes from crypto.randomBytes |
| resource, amount, asset, payTo, network | the exact terms offered |
| issuedAt, expiresAt | expiry 10 minutes by default |
| status | issued, redeemed |
| tx, wallet, redeemedAt | filled on redemption |

Redemption algorithm, all steps must pass
1. Challenge exists, status issued (or redeemed by this same tx and secret, see retries), now <= expiresAt plus a 60 s grace for ledger close.
2. accepted terms equal the stored terms exactly.
3. getTransaction(tx) is SUCCESS and its ledger close time is <= expiresAt.
4. The invoked contract's executable wasm hash (read from its instance ledger entry) is in the merchant's trusted wallet hash list, and the wallet's stored verifier is in the trusted verifier list.
5. A paid event from that wallet has merchant == payTo, amount == price, reference == sha256(c + k).
6. A SAC transfer event in the same transaction moves exactly amount of asset from the wallet to payTo.
7. Persist status redeemed with tx and wallet before serving.

Retries: if the same (challenge, tx, k) comes back after redemption, the merchant serves again. Only the payer knows k, so this is idempotent for the payer and closed to everyone else. Any other combination gets 402 "payment already used".

### 7.4 Receipt schema (RUA receipt v1)

| Field | Required | Authenticated by |
| --- | --- | --- |
| version (1) | yes | format |
| network (stellar:testnet), networkPassphraseHash | yes | verifier's RPC network id |
| tx, ledger, ledgerCloseTime | yes | getTransaction |
| wallet, walletWasmHash | yes | contract instance entry |
| verifier | yes | wallet instance storage |
| mandateId, commitment | yes | paid event (topic and data) |
| merchant, asset, amount | yes | paid event plus SAC transfer event |
| reference | yes | paid event |
| nonce, spentAfter | yes | paid event |
| proof (a, b, c) | optional | transaction arguments, for archives |
| challenge, secret | never in a shared receipt | only in the private redemption message |

Never included: merchant list, limits, budget, task label, prover data.

Receipts can be checked through public RPC while it still keeps the transaction (about 7 days on testnet, to be confirmed). After that, checking needs an archive source such as Horizon history. The dashboard will say which source it used.

verifyReceipt(receipt, rpc, trust) re-reads the transaction and checks every required field against the ledger, the trusted wallet hashes and verifiers, and the network. It returns a list of checks with pass or fail, so the dashboard can show each one. A receipt is "verified" only if every required check passes.

### 7.5 H-1 fix and regression test

- Fix: hash-locked reference in pay and paid, merchant challenge store with exact-term matching, wasm hash and verifier trust list, persistent redemption.
- Regression test M-01 (agent/test/merchant.test.ts): an observer presents a real paid transaction's hash and the public reference, without k. On the current code the equivalent request is served, so the test fails. After the fix it gets 402 and the payer with k is served. The ledger reads in this test come from a recorded fixture of a real testnet transaction plus a stub RPC, because the test is about the merchant's decision, not proof validity. The proof path is covered separately by contract tests with real proofs.
