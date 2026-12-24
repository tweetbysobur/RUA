# Root causes: R-02 and D-06

RUA is a testnet project. It is not production-ready and has had no independent external audit.

## R-02: a payment charged the agent about 15 XLM of storage rent

Status: fixed in commit 4858488. Seen on the first v2 deployment (commit 3bcdf56).

Evidence: CI run 50826104799 (`verify live deployment`). Payment #0 (tx `9d801bb0...`) was charged 149,574,796 stroops, of which 149,551,695 was rent. Payment #1 was charged 39,755.

Cause:

1. `Verifier::verify` called `env.storage().instance().extend_ttl(100_000, 500_000)`. This call extends the contract instance and its code.
2. The agent is the source of `pay`, so the agent paid any rent that call raised.
3. The verifier's code entry was already on chain before the deploy. Read on 23 December: last modified at ledger 6334560 (19 December), live until 6867417.
4. At the first payment (about ledger 6367500) it had about 88,000 ledgers left. That is below the 100,000 threshold. The code was extended to 500,000 ledgers.
5. The wallet code was new (last modified 6367412), had about 120,000 ledgers left, and was not extended.

Points 1, 2 and the fee are direct evidence. Points 4 and 5 follow from the ledger numbers.

The fix:

- `verify` no longer extends anything. `pay` no longer extends the wallet instance or code.
- The agent has a fee cap, 1 XLM by default, checked before signing.

After the fix, payments #0 and #1 on the current deployment were charged 32,760 and 32,762 stroops, rent 9,670 (CI run 51147653658).

What a payment can still pay for: the reference entry, the mandate entry (extended when it has under 100,000 ledgers left) and the token contract's balance entry (extended by the token contract itself). These are small entries. The fee cap bounds the total. The cost of a mandate extension has not been measured.

## D-06: storage could expire before the judging window

Status: fixed for the contracts, code and mandates. **Still open for the wallet's token balance on the current deployment.**

Cause:

1. At 3bcdf56 `scripts/deploy.sh` extended nothing.
2. A new testnet entry starts with about 120,000 ledgers, about 7 days.
3. The contract only extended entries under 100,000 ledgers, and only when called. Fresh entries were above that.
4. Evidence: CI run 50826104799, wallet live until ledger 6488372 at ledger 6368185, about 7 days.

Fixed in 4858488: `scripts/extend-ttl.sh` extends the wallet, verifier, code and mandates, and `deploy.sh` runs it.

Found in this review: the wallet's XLM is an entry in the native token contract, with its own lifetime. No script extended it and the live check did not read it. On the current deployment it was live until ledger 6906874, about 21 January 2027. Everything else runs to about ledger 7425461, about 20 February 2027 (read at ledger 6397897 on 23 December).

The script now extends it. The live entry has not been extended. See checkpoint 1 in the [runbook](runbook.md).

What happens if it lapses was not tested.

## Other problems found and fixed in this review

| Problem | Effect | Fix |
| --- | --- | --- |
| `start.sh` installed the agent's packages after deploying, but deploying needs them (since 4858488) | On a fresh clone the deploy stopped at its last step. CI installed packages first, so it did not show | Install before deploying. Test S-05 |
| A missing fee estimate counted as 0 | It would pass the cap. The SDK refused a failed simulation later, so no loss is known | Refuse an unknown fee. Check the signed fee too |
| `AGENT_MAX_FEE` was read loosely (`0x10`, `-1`) | A typo could change the cap | Positive whole numbers only |
| The acceptance run left its throwaway recovery address on the wallet | The wallet keeps trusting a key nobody kept. It is still set on the current deployment | The run removes it and checks |

## Change list

| Files | Why | Security effect |
| --- | --- | --- |
| `agent/src/wallet.ts`, `agent/src/agent.ts`, `agent/test/fee.test.ts` | Fee cap gaps | Fails closed |
| `scripts/extend-ttl.sh`, `agent/src/storage-keys.ts`, `agent/test/extend-ttl.test.ts` | Balance lifetime | Extension needs no owner authority and moves no funds |
| `scripts/start.sh`, `scripts/test-start.sh` | Fresh clone | None |
| `agent/acceptance.ts`, `.github/workflows/acceptance.yml` | Recovery cleanup, ledger numbers, JSON results as a CI artifact | The artifact holds public values only |
| `contracts/wallet/src/test.rs`, `agent/test/merchant.test.ts` | Missing tests | Tests only |
| `README.md`, `docs/acceptance/` | Describe the code and deployment as they are | None |

No contract, circuit or key changed. **These fixes need no new contract deployment.**
