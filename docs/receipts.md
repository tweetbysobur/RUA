# Payment challenge and receipts

How a shop asks for money, how it knows who paid, and what a receipt proves.

## Why a plain reference is not enough

A reference written on chain is public. If the merchant only matched "reference in event equals challenge I issued", an observer could copy both the hash and the reference. So the reference is a hash lock. The shop issues a challenge c. The agent picks a secret k and puts ref = sha256(c + k) on chain. Only the payer knows k, and the shop serves only someone who reveals it.

## Messages

The headers and message shapes follow x402 v2. The scheme is RUA's own, `rua-zk`. Each header is base64-encoded JSON.

`PAYMENT-REQUIRED`, on the 402. One entry of `accepts`:

```json
{
  "scheme": "rua-zk",
  "network": "stellar:testnet",
  "asset": "C... token contract, XLM or USDC",
  "amount": "1000000",
  "payTo": "G... the shop",
  "maxTimeoutSeconds": 600,
  "extra": {
    "challenge": "64 hex chars, 32 random bytes",
    "challengeExpiresAt": 1766400000,
    "resource": "/network"
  }
}
```

`PAYMENT-SIGNATURE`, on the retry after paying:

```json
{
  "x402Version": 2,
  "accepted": { "...": "same requirements as offered" },
  "payload": { "transaction": "tx hash", "challenge": "c hex", "secret": "k hex" }
}
```

`PAYMENT-RESPONSE`, on success: `success`, `transaction`, `network`, `payer` (the wallet) and `extra.receipt`, [described below](#receipt-schema-rua-receipt-v1).

## The shop's challenge store

One JSON file per shop, `.rua/merchant-PORT.json`. It is written to a temporary file and then renamed, so a crash never leaves half a record. Challenges are dropped two days after they expire.

| Field | Meaning |
| --- | --- |
| challenge | 32 random bytes |
| resource, amount, asset, payTo, network | the exact terms offered |
| issuedAt, expiresAt | a challenge lasts 10 minutes |
| status | issued, redeemed |
| tx, wallet, redeemedAt, secretHash | filled when it is redeemed. The secret itself is not kept |

The shop serves only if every step passes:

1. The challenge exists for this resource, its status is issued (or redeemed by this same transaction and secret, see below), and it expired no more than 60 seconds ago.
2. The accepted terms equal the stored terms exactly.
3. The transaction succeeded, and its ledger closed before the challenge expired.
4. A `paid` event in it has this shop as merchant, the exact price and the reference sha256(c + k).
5. The wallet that emitted it runs code on the shop's trusted list, and uses a verifier on the trusted list. Both are read from the wallet's ledger entry.
6. A transfer event of the token contract, in the same transaction, moves exactly that amount from the wallet to the shop.
7. The challenge is saved as redeemed before the data goes out.

If the same challenge, transaction and secret come back, the shop serves again. Only the payer knows k, so the payer can retry and nobody else can. Anything else gets a 402 with "payment already used".

## Receipt schema (RUA receipt v1)

| Field | What it is | Checked against |
| --- | --- | --- |
| `version` | 1 | |
| `network`, `networkId` | `stellar:testnet` and the sha256 of its passphrase | The network the checker reads |
| `tx`, `ledger`, `ledgerCloseTime` | The transaction and when it landed | The transaction |
| `wallet`, `walletWasmHash`, `verifier` | Who paid, with which code and which verifier | The wallet's ledger entry and the checker's trusted lists |
| `mandateId`, `commitment` | The mandate and the policy commitment it was paid under | The `paid` event |
| `merchant`, `asset`, `amount` | Who got how much of which token | The `paid` event and the token's own transfer event |
| `reference` | sha256(c + k) | The `paid` event |
| `nonce`, `spentAfter` | The payment's number in the mandate, and the total spent after it | The `paid` event |

A receipt never holds the challenge, the secret, the list of approved shops, a limit, the budget or the task.

`verifyReceipt` in [`agent/src/receipt.ts`](../agent/src/receipt.ts) reads the transaction again and checks every field. It returns a list of checks, each passed or failed, and the dashboard shows them one by one. A receipt counts as verified only if all of them pass. The shop, the agent and the dashboard share this code.

Public RPC servers keep testnet transactions for about 7 days. To check an older receipt you need another source, such as a block explorer or an archive.

## How it is tested

In test M-01 (`agent/test/merchant.test.ts`) an observer presents a paid transaction's hash and its public reference, without k, and gets a 402. The payer, who knows k, is served. All tests are listed in [Testing](testing.md#test-index).
