#!/usr/bin/env bash
# Run the agent against two demo merchants on testnet, under mandate 1:
#   1. pays an approved merchant inside the limits (two purchases)
#   2. the owner's prover refuses an item above the mandate's per-payment limit
#   3. the owner's prover refuses a merchant the mandate does not approve
#   4. the agent itself refuses a website that is not on its own list
# With DEMO_STEPS=ai an AI model decides what to buy instead of this script.
# It also shows that copying a payment's public tx hash does not buy anything.
# The owner's prover holds the policy; the agent only gets proofs or bare
# refusals. Refusals happen before any transaction, so nothing is sent.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
[ -f agent/.env ] && [ -f agent/owner.env ] || die "run scripts/start.sh first"
guard_network
WALLET_ID=$(sed -n 's/^WALLET_ID=//p' agent/.env)
SHOP_PUBLIC=$(sed -n 's/^MERCHANT_PUBLIC=//p' agent/.env)
STRANGER_PUBLIC=$(sed -n 's/^STRANGER_PUBLIC=//p' agent/.env)
SYMBOL=$(sed -n 's/^TOKEN_SYMBOL=//p' agent/.env)
SYMBOL=${SYMBOL:-XLM}
[ -d agent/node_modules ] || (cd agent && npm ci --silent)

LOGS="$RUN_DIR/logs"
mkdir -p "$LOGS"
cleanup() {
  local code=$?
  stop_ours
  if [ "$code" -ne 0 ]; then
    echo; echo "== owner's policy prover log"; cat "$LOGS/prover.log" 2>/dev/null || true
    echo; echo "== approved shop log"; cat "$LOGS/shop.log" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# exec so the PID is node itself, and output goes to files, so nothing keeps
# a pipe open after the demo ends.
start_service prover 4030 wallet "$WALLET_ID" "$LOGS/prover.log" \
  bash -c 'cd agent && RUA_ENV_FILE=owner.env exec node --import tsx src/prover-server.ts'
start_service shop 4021 payTo "$SHOP_PUBLIC" "$LOGS/shop.log" \
  bash -c 'cd agent && MERCHANT_PORT=4021 exec node --import tsx src/merchant.ts'
start_service stranger 4022 payTo "$STRANGER_PUBLIC" "$LOGS/stranger.log" \
  bash -c "cd agent && MERCHANT_PORT=4022 MERCHANT_PUBLIC=$STRANGER_PUBLIC exec node --import tsx src/merchant.ts"

if [ "${DEMO_STEPS:-1}" = 0 ]; then
  echo "Prover on 4030, shop on 4021, unapproved merchant on 4022. Logs in $LOGS. Ctrl+C stops what this run started."
  while :; do sleep 3600; done
fi

agent() { (cd agent && timeout 180 node --import tsx src/cli.ts "$@"); }
step() { echo; echo "== $1"; }

step "wallet before"
agent status
if [ "${DEMO_STEPS:-1}" = ai ]; then
  step "an AI model gets a task and shops for it under mandate 1"
  (cd agent && timeout 600 node --import tsx src/ai-cli.ts)
  step "wallet after"
  agent status
  exit 0
fi
step "buy live network snapshot from approved shop (0.1 $SYMBOL)"
agent fetch http://localhost:4021/network | tee "$LOGS/first.log"
PAID_TX=$(sed -n 's/^agent: paid on chain, tx //p' "$LOGS/first.log")
step "someone copies that payment's tx hash from the ledger and tries to use it"
agent copy-payment http://localhost:4021/network "$PAID_TX"
step "buy fee stats from approved shop (0.2 $SYMBOL)"
agent fetch http://localhost:4021/fees
step "try a 6 $SYMBOL report: above the mandate's private 5 $SYMBOL limit"
agent fetch http://localhost:4021/report || true
step "try a merchant the agent knows but the mandate does not approve"
agent fetch http://localhost:4022/network || true
step "try a website that is not on the agent's own list"
agent fetch http://127.0.0.1:4021/network || true
step "wallet after"
agent status
