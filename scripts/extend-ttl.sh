#!/usr/bin/env bash
# Keep the deployed wallet, its token balance, its verifier and its mandates
# live on testnet.
# Payments never pay this storage rent. The account running this does.
#   scripts/extend-ttl.sh [ledgers]   default 518400, about 30 days at 5 s a ledger
# SOURCE picks the paying account (default rua-owner, a stellar CLI identity).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
guard_network

LEDGERS=${1:-518400}
[[ "$LEDGERS" =~ ^[0-9]+$ ]] || die "ledgers must be a number"
SOURCE=${SOURCE:-rua-owner}
DEPLOYMENT=deployments/testnet.local.json
[ -f "$DEPLOYMENT" ] || die "no $DEPLOYMENT. Run scripts/start.sh first."
[ -d agent/node_modules ] || die "missing the agent's packages. Install: (cd agent && npm ci)"
field() { node -e 'const d=require(process.argv[1]);process.stdout.write(String(d[process.argv[2]]??""))' "./$DEPLOYMENT" "$1"; }
WALLET=$(field wallet)
VERIFIER=$(field verifier)
TOKEN=$(field token)
[ -n "$TOKEN" ] || die "no token in $DEPLOYMENT"
storage_key() { (cd agent && node --import tsx src/storage-keys.ts "$@"); }
# extend <label> <stellar contract extend options...>
extend() {
  local label=$1 out
  shift
  out=$(stellar contract extend --quiet --ttl-ledger-only --ledgers-to-extend "$LEDGERS" --source-account "$SOURCE" --network testnet "$@") ||
    die "could not extend $label"
  printf '%-16s live until ledger %s\n' "$label" "$out"
}

extend wallet --id "$WALLET"
extend verifier --id "$VERIFIER"
# The wallet's money is an entry in the token contract with its own lifetime.
key=$(storage_key balance "$WALLET")
extend "wallet balance" --id "$TOKEN" --key-xdr "$key"
for name in wallet verifier; do
  hash=$(field "${name}_wasm_hash")
  [ -z "$hash" ] || extend "$name code" --wasm-hash "$hash"
done
MANDATES=$(stellar contract invoke --quiet --id "$WALLET" --source-account "$SOURCE" --network testnet --send=no -- status 2>/dev/null |
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s).mandates)))')
for id in $(seq 1 "$MANDATES"); do
  key=$(storage_key mandate "$id")
  extend "mandate $id" --id "$WALLET" --key-xdr "$key"
done
