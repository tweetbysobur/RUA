#!/usr/bin/env bash
# One command for the whole RUA testnet demo.
#   scripts/start.sh            deploy once (or reuse), then run the demo
#   scripts/start.sh --fresh    deploy a new wallet even if one exists
#   scripts/start.sh --ai       let an AI model do the shopping (needs agent/ai.env)
#   scripts/start.sh --usdc     pay in Circle's testnet USDC instead of XLM
#   scripts/start.sh --no-demo  start the prover and merchants and keep them running
# It never touches anything but Stellar testnet, never installs tools, and
# Ctrl+C stops only what this run started.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

FRESH=0
DEMO=1
for arg in "$@"; do
  case "$arg" in
    --fresh) FRESH=1 ;;
    --no-demo) DEMO=0 ;;
    --ai) DEMO=ai ;;
    --usdc) export RUA_ASSET=usdc ;;
    -h | --help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $arg (use --fresh, --ai, --usdc or --no-demo)" ;;
  esac
done

[ "$DEMO" != ai ] || [ -f agent/ai.env ] || die "--ai needs a model. Copy agent/ai.env.example to agent/ai.env and fill it in."

asset_id >/dev/null
echo "== checking tools"
preflight
echo "== checking the network is Stellar testnet"
guard_network

# Deploying needs them: extend-ttl.sh derives storage keys with the SDK.
echo "== installing the agent's packages"
[ -d agent/node_modules ] || (cd agent && npm ci --silent)

DEPLOYMENT=deployments/testnet.local.json
deployed_wallet() { [ -f "$DEPLOYMENT" ] && sed -n 's/.*"wallet": "\(C[A-Z0-9]*\)".*/\1/p' "$DEPLOYMENT"; }

# The deployment is reused only if every file the demo needs is here and the
# wallet still answers on testnet. Testnet resets wipe old contracts.
reusable() {
  local wallet
  wallet=$(deployed_wallet)
  [ -n "$wallet" ] && [ -f agent/.env ] && [ -f agent/owner.env ] && [ -f prover.json ] && [ -d mandates ] || return 1
  [ "$(sed -n 's/^WALLET_ID=//p' agent/.env)" = "$wallet" ] || return 1
  # A wallet that holds the other token is not reused.
  [ "$(sed -n 's/^TOKEN_ID=//p' agent/.env)" = "$(stellar contract id asset --asset "$(asset_id)" --network testnet)" ] || return 1
  stellar contract invoke --quiet --id "$wallet" --source-account rua-owner --network testnet --send=no -- status >/dev/null 2>&1
}

if [ "$FRESH" = 0 ] && reusable; then
  echo "== reusing wallet $(deployed_wallet) (run with --fresh for a new one)"
else
  [ "$FRESH" = 1 ] || echo "== no working deployment found, deploying a new one"
  scripts/deploy.sh
fi
[ "${RUA_START_STOP_AFTER:-}" = deploy ] && exit 0

status=0
DEMO_STEPS=$DEMO scripts/demo.sh || status=$?

WALLET=$(deployed_wallet)
VERIFIER=$(sed -n 's/.*"verifier": "\(C[A-Z0-9]*\)".*/\1/p' "$DEPLOYMENT")
WALLET_CODE=$(sed -n 's/.*"wallet_wasm_hash": "\([0-9a-f]*\)".*/\1/p' "$DEPLOYMENT")
cat <<TXT

== where to look
wallet     $WALLET
verifier   $VERIFIER
mandate    $(sed -n 's/.*"mandate": \([0-9]*\).*/\1/p' "$DEPLOYMENT")
explorer   https://stellar.expert/explorer/testnet/contract/$WALLET
logs       $RUN_DIR/logs/

Your dashboard: run this, then open http://localhost:5173
cd web && npm install && VITE_WALLET_ID=$WALLET \\
  VITE_TRUSTED_VERIFIERS=$VERIFIER \\
  VITE_TRUSTED_WALLET_WASM_HASHES=$WALLET_CODE npm run dev
TXT
exit "$status"
