#!/usr/bin/env bash
# Deploy RUA to Stellar testnet from scratch: fresh testnet identities, the
# verifier, a wallet with one mandate under a private demo policy, and 50 XLM.
# Needs: Stellar CLI 30+, Rust 1.93+ with the wasm32v1-none target, Node 22.12+.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/lib.sh
NETWORK=testnet
preflight
guard_network
UNIT=10000000 # one XLM or one USDC: both use 7 decimals
asset_id >/dev/null
SYMBOL=$(asset_symbol)
# 50 XLM from friendbot, or 10 USDC bought with friendbot XLM.
if [ "$SYMBOL" = USDC ]; then FUND=10; else FUND=50; fi

identity() {
  if ! stellar keys address "$1" >/dev/null 2>&1; then
    stellar keys generate "$1" --network "$NETWORK" --fund >/dev/null
  else
    stellar keys fund "$1" --network "$NETWORK" >/dev/null 2>&1 || true
  fi
  stellar keys address "$1"
}

echo "1/8 testnet identities"
OWNER=$(identity rua-owner)
AGENT=$(identity rua-agent)
SHOP=$(identity rua-shop)
CAFE=$(identity rua-cafe)
STRANGER=$(identity rua-stranger)
TOKEN=$(stellar contract id asset --asset "$(asset_id)" --network "$NETWORK")

if [ "$SYMBOL" = USDC ]; then
  echo "    testnet USDC: trustlines, and the owner swaps friendbot XLM for it"
  for name in rua-owner rua-shop rua-cafe rua-stranger; do
    stellar tx new change-trust --quiet --source-account "$name" --line "$USDC_ASSET" --network "$NETWORK" >/dev/null
  done
  HELD=$(stellar contract invoke --quiet --id "$TOKEN" --source-account rua-owner --network "$NETWORK" --send=no -- balance --id "$OWNER" | tr -d '"')
  if ((HELD < FUND * UNIT)); then
    stellar tx new path-payment-strict-receive --quiet --source-account rua-owner --network "$NETWORK" \
      --send-asset native --send-max $((5000 * UNIT)) --destination "$OWNER" \
      --dest-asset "$USDC_ASSET" --dest-amount $(((FUND + 2) * UNIT)) >/dev/null ||
      die "the testnet exchange did not sell USDC. Get some from https://faucet.circle.com (Stellar testnet) for $OWNER, then run this again."
  fi
fi

echo "2/8 building zkpay prover and contracts"
cargo build --quiet --release --locked --manifest-path zk/Cargo.toml
# Without the CLI's optimizer, which some builds of the CLI lack, the code hashes match the README.
(cd contracts && stellar contract build --quiet --optimize=false >/dev/null)
WASM=contracts/target/wasm32v1-none/release

echo "3/8 deploying verifier with keys/vk.json"
VERIFIER=$(stellar contract deploy --quiet --wasm "$WASM/rua_verifier.wasm" --source-account rua-owner --network "$NETWORK" \
  -- --vk "$(cat keys/vk.json)")

echo "4/8 deploying wallet"
WALLET=$(stellar contract deploy --quiet --wasm "$WASM/rua_wallet.wasm" --source-account rua-owner --network "$NETWORK" \
  -- --owner "$OWNER" --token "$TOKEN" --verifier "$VERIFIER")

echo "5/8 writing a private mandate policy (shop and cafe approved, 5 $SYMBOL per payment, 12 $SYMBOL in total)"
mkdir -p mandates
COMMITMENT=$(zk/target/release/zkpay new-policy \
  --merchant "$SHOP" --merchant "$CAFE" \
  --per-payment-limit $((5 * UNIT)) --budget $((12 * UNIT)) --task "demo: buy testnet data" --out mandates/demo.json)

DAYS=${MANDATE_DAYS:-7}
[[ "$DAYS" =~ ^[1-9][0-9]*$ ]] || die "MANDATE_DAYS must be a whole number of days"
echo "6/8 issuing mandate 1 to the agent for $DAYS days"
NOW=$(date +%s)
MANDATE=$(stellar contract invoke --quiet --id "$WALLET" --source-account rua-owner --network "$NETWORK" --send=yes \
  -- create_mandate --agent "$AGENT" --commitment "$COMMITMENT" --valid_from $((NOW - 300)) --valid_until $((NOW + DAYS * 86400)))

echo "7/8 funding wallet with $FUND $SYMBOL from the owner"
stellar contract invoke --quiet --id "$TOKEN" --source-account rua-owner --network "$NETWORK" \
  -- transfer --from "$OWNER" --to "$WALLET" --amount $((FUND * UNIT)) >/dev/null

random_hex() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
sha() { printf %s "$1" | sha256sum | cut -d' ' -f1; }
AGENT_TOKEN=$(random_hex)
ADMIN_TOKEN=$(random_hex)
RPC=${RPC_URL:-https://soroban-testnet.stellar.org}
PASSPHRASE="Test SDF Network ; September 2015"
# Merchants accept payments only from this wallet code and this verifier.
WALLET_WASM_HASH=$(sha256sum "$WASM/rua_wallet.wasm" | cut -d' ' -f1)
VERIFIER_WASM_HASH=$(sha256sum "$WASM/rua_verifier.wasm" | cut -d' ' -f1)
umask 077

# Owner side: only the prover reads the policy. Tokens are stored as hashes.
cat > prover.json <<JSON
{
  "network": "testnet",
  "wallet": "$WALLET",
  "mandates": { "$MANDATE": "mandates/demo.json" },
  "tokens": [
    { "name": "demo-agent", "sha256": "$(sha "$AGENT_TOKEN")", "mandates": [$MANDATE],
      "perMinute": 10, "refusals": { "max": 5, "windowMinutes": 60 }, "lockMinutes": 60 }
  ],
  "adminTokenSha256": "$(sha "$ADMIN_TOKEN")"
}
JSON

cat > agent/owner.env <<ENV
RPC_URL=$RPC
NETWORK_PASSPHRASE=$PASSPHRASE
PROVER_CONFIG=prover.json
PROVING_KEY_PATH=keys/spend.pk
ZKPAY_BIN=zk/target/release/zkpay
PROVER_PORT=4030
# Paste into the dashboard to see refusals. Never give it to an agent.
ADMIN_TOKEN=$ADMIN_TOKEN
ENV

# Agent side: no policy, only the prover's address, its own token and what it is willing to pay.
cat > agent/agent-policy.json <<JSON
{
  "maxAmountPerRequest": "$((10 * UNIT))",
  "merchants": [
    { "origin": "http://localhost:4021", "payTo": ["$SHOP"], "maxAmount": "$((10 * UNIT))" },
    { "origin": "http://localhost:4022", "payTo": ["$STRANGER"], "maxAmount": "$((10 * UNIT))" }
  ]
}
JSON

cat > agent/.env <<ENV
RPC_URL=$RPC
NETWORK_PASSPHRASE=$PASSPHRASE
WALLET_ID=$WALLET
TOKEN_ID=$TOKEN
TOKEN_SYMBOL=$SYMBOL
AGENT_SECRET=$(stellar keys secret rua-agent)
RUA_MANDATE_ID=$MANDATE
AGENT_POLICY=agent/agent-policy.json
PROVER_URL=http://127.0.0.1:4030
PROVER_TOKEN=$AGENT_TOKEN
MERCHANT_PUBLIC=$SHOP
TRUSTED_WALLET_WASM_HASHES=$WALLET_WASM_HASH
TRUSTED_VERIFIERS=$VERIFIER
STRANGER_PUBLIC=$STRANGER
CAFE_PUBLIC=$CAFE
MERCHANT_PORT=4021
ENV

mkdir -p deployments
cat > "deployments/$NETWORK.local.json" <<JSON
{
  "network": "$NETWORK",
  "verifier": "$VERIFIER",
  "wallet": "$WALLET",
  "wallet_wasm_hash": "$WALLET_WASM_HASH",
  "verifier_wasm_hash": "$VERIFIER_WASM_HASH",
  "token": "$TOKEN",
  "owner": "$OWNER",
  "agent": "$AGENT",
  "mandate": $MANDATE,
  "mandate_commitment": "$COMMITMENT",
  "merchants": { "shop": "$SHOP", "cafe": "$CAFE", "stranger_not_approved": "$STRANGER" }
}
JSON

echo "8/8 keeping the wallet, verifier and mandate live for ${TTL_LEDGERS:-518400} ledgers (the owner pays, never the agent)"
scripts/extend-ttl.sh "${TTL_LEDGERS:-518400}"

echo
echo "verifier   $VERIFIER"
echo "wallet     $WALLET"
echo "mandate    $MANDATE ($COMMITMENT)"
echo "Wrote agent/.env and agent/agent-policy.json (agent), agent/owner.env, prover.json and mandates/ (owner, private), deployments/$NETWORK.local.json."
echo "Next: scripts/demo.sh, or scripts/start.sh to do both"
