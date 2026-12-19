#!/usr/bin/env bash
# Run the agent against two demo merchants on testnet:
#   1. pays an approved merchant inside the limits (two purchases)
#   2. is refused by its own policy for an item above the per-payment cap
#   3. is refused for a merchant that is not on the approved list
# Refusals happen before any transaction, so nothing is sent for them.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f agent/.env ] || { echo "run scripts/deploy.sh first" >&2; exit 1; }
STRANGER_PUBLIC=$(sed -n 's/^STRANGER_PUBLIC=//p' agent/.env)
[ -d agent/node_modules ] || (cd agent && npm ci --silent)

LOGS=$(mktemp -d)
cleanup() {
  kill "${SHOP_PID:-}" "${STRANGER_PID:-}" 2>/dev/null || true
  echo; echo "== approved shop log"; cat "$LOGS/shop.log" 2>/dev/null || true
}
trap cleanup EXIT

# exec so the PID is node itself, and merchant output goes to files, not to
# this script's stdout, so nothing keeps a pipe open after the demo ends.
(cd agent && MERCHANT_PORT=4021 exec node --import tsx src/merchant.ts) >"$LOGS/shop.log" 2>&1 & SHOP_PID=$!
(cd agent && MERCHANT_PORT=4022 MERCHANT_PUBLIC="$STRANGER_PUBLIC" exec node --import tsx src/merchant.ts) >"$LOGS/stranger.log" 2>&1 & STRANGER_PID=$!
for port in 4021 4022; do
  for _ in $(seq 1 50); do curl -s "localhost:$port/" >/dev/null && break; sleep 0.2; done
done

agent() { (cd agent && timeout 180 node --import tsx src/cli.ts "$@"); }
step() { echo; echo "== $1"; }

step "wallet before"
agent status
step "buy live network snapshot from approved shop (0.1 XLM)"
agent fetch http://localhost:4021/network
step "buy fee stats from approved shop (0.2 XLM)"
agent fetch http://localhost:4021/fees
step "try a 6 XLM report: above the private 5 XLM per-payment cap"
agent fetch http://localhost:4021/report || true
step "try a merchant that is not on the approved list"
agent fetch http://localhost:4022/network || true
step "wallet after"
agent status
