#!/usr/bin/env bash
# Run the agent against two demo merchants on testnet, under mandate 1:
#   1. pays an approved merchant inside the limits (two purchases)
#   2. the owner's prover refuses an item above the mandate's per-payment limit
#   3. the owner's prover refuses a merchant the mandate does not approve
#   4. the agent itself refuses a website that is not on its own list
# It also shows that copying a payment's public tx hash does not buy anything.
# The owner's prover holds the policy; the agent only gets proofs or bare
# refusals. Refusals happen before any transaction, so nothing is sent.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f agent/.env ] && [ -f agent/owner.env ] || { echo "run scripts/deploy.sh first" >&2; exit 1; }
STRANGER_PUBLIC=$(sed -n 's/^STRANGER_PUBLIC=//p' agent/.env)
[ -d agent/node_modules ] || (cd agent && npm ci --silent)

LOGS=$(mktemp -d)
cleanup() {
  kill "${PROVER_PID:-}" "${SHOP_PID:-}" "${STRANGER_PID:-}" 2>/dev/null || true
  echo; echo "== owner's policy prover log"; cat "$LOGS/prover.log" 2>/dev/null || true
  echo; echo "== approved shop log"; cat "$LOGS/shop.log" 2>/dev/null || true
}
trap cleanup EXIT

# exec so the PID is node itself, and merchant output goes to files, not to
# this script's stdout, so nothing keeps a pipe open after the demo ends.
(cd agent && RUA_ENV_FILE=owner.env exec node --import tsx src/prover-server.ts) >"$LOGS/prover.log" 2>&1 & PROVER_PID=$!
(cd agent && MERCHANT_PORT=4021 exec node --import tsx src/merchant.ts) >"$LOGS/shop.log" 2>&1 & SHOP_PID=$!
(cd agent && MERCHANT_PORT=4022 MERCHANT_PUBLIC="$STRANGER_PUBLIC" exec node --import tsx src/merchant.ts) >"$LOGS/stranger.log" 2>&1 & STRANGER_PID=$!
for port in 4021 4022 4030; do
  for _ in $(seq 1 50); do curl -s "localhost:$port/health" >/dev/null && break; sleep 0.2; done
done

agent() { (cd agent && timeout 180 node --import tsx src/cli.ts "$@"); }
step() { echo; echo "== $1"; }

step "wallet before"
agent status
step "buy live network snapshot from approved shop (0.1 XLM)"
agent fetch http://localhost:4021/network | tee "$LOGS/first.log"
PAID_TX=$(sed -n 's/^agent: paid on chain, tx //p' "$LOGS/first.log")
step "someone copies that payment's tx hash from the ledger and tries to use it"
agent copy-payment http://localhost:4021/network "$PAID_TX"
step "buy fee stats from approved shop (0.2 XLM)"
agent fetch http://localhost:4021/fees
step "try a 6 XLM report: above the mandate's private 5 XLM limit"
agent fetch http://localhost:4021/report || true
step "try a merchant the agent knows but the mandate does not approve"
agent fetch http://localhost:4022/network || true
step "try a website that is not on the agent's own list"
agent fetch http://127.0.0.1:4021/network || true
step "wallet after"
agent status
