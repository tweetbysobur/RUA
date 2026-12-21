#!/usr/bin/env bash
# Deploy RUA to Stellar testnet from scratch: fresh testnet identities, the
# verifier, a wallet with a private demo policy, and 50 XLM of funding.
# Needs: stellar CLI 30+, Rust with the wasm32v1-none target, Node 22.12+.
set -euo pipefail
cd "$(dirname "$0")/.."

NETWORK="${NETWORK:-testnet}"
XLM=10000000

need() { command -v "$1" >/dev/null || { echo "missing $1: $2" >&2; exit 1; }; }
need stellar "install with: cargo install --locked stellar-cli"
need cargo "install Rust from rustup.rs, then: rustup target add wasm32v1-none"
need node "install Node 22.12 or later"

identity() {
  if ! stellar keys address "$1" >/dev/null 2>&1; then
    stellar keys generate "$1" --network "$NETWORK" --fund >/dev/null
  else
    stellar keys fund "$1" --network "$NETWORK" >/dev/null 2>&1 || true
  fi
  stellar keys address "$1"
}

echo "1/6 testnet identities"
OWNER=$(identity rua-owner)
AGENT=$(identity rua-agent)
SHOP=$(identity rua-shop)
CAFE=$(identity rua-cafe)
STRANGER=$(identity rua-stranger)

echo "2/6 building zkpay prover and contracts"
cargo build --quiet --release --manifest-path zk/Cargo.toml
(cd contracts && stellar contract build --quiet >/dev/null)
WASM=contracts/target/wasm32v1-none/release

echo "3/6 deploying verifier with keys/vk.json"
VERIFIER=$(stellar contract deploy --quiet --wasm "$WASM/rua_verifier.wasm" --source-account rua-owner --network "$NETWORK" \
  -- --vk "$(cat keys/vk.json)")

echo "4/6 writing a private policy (shop and cafe approved, 5 XLM per payment, 12 XLM per day)"
COMMITMENT=$(zk/target/release/zkpay new-policy \
  --merchant "$SHOP" --merchant "$CAFE" \
  --per-payment-cap $((5 * XLM)) --daily-cap $((12 * XLM)) --out policy.json)

echo "5/6 deploying wallet"
TOKEN=$(stellar contract id asset --asset native --network "$NETWORK")
WALLET=$(stellar contract deploy --quiet --wasm "$WASM/rua_wallet.wasm" --source-account rua-owner --network "$NETWORK" \
  -- --owner "$OWNER" --agent "$AGENT" --token "$TOKEN" --verifier "$VERIFIER" --commitment "$COMMITMENT")

echo "6/6 funding wallet with 50 XLM from the owner"
stellar contract invoke --quiet --id "$TOKEN" --source-account rua-owner --network "$NETWORK" \
  -- transfer --from "$OWNER" --to "$WALLET" --amount $((50 * XLM)) >/dev/null

PROVER_TOKEN=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
# Merchants accept payments only from this wallet code and this verifier.
WALLET_WASM_HASH=$(sha256sum "$WASM/rua_wallet.wasm" | cut -d' ' -f1)
RPC=${RPC_URL:-https://soroban-testnet.stellar.org}

# Owner side: only the prover reads the policy.
cat > agent/owner.env <<ENV
RPC_URL=$RPC
NETWORK_PASSPHRASE=Test SDF Network ; September 2015
WALLET_ID=$WALLET
POLICY_PATH=policy.json
PROVING_KEY_PATH=keys/spend.pk
ZKPAY_BIN=zk/target/release/zkpay
PROVER_TOKEN=$PROVER_TOKEN
PROVER_PORT=4030
ENV

# Agent side: no policy, only the prover's address and token.
cat > agent/.env <<ENV
RPC_URL=$RPC
NETWORK_PASSPHRASE=Test SDF Network ; September 2015
WALLET_ID=$WALLET
TOKEN_ID=$TOKEN
AGENT_SECRET=$(stellar keys secret rua-agent)
PROVER_URL=http://127.0.0.1:4030
PROVER_TOKEN=$PROVER_TOKEN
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
  "token": "$TOKEN",
  "owner": "$OWNER",
  "agent": "$AGENT",
  "merchants": { "shop": "$SHOP", "cafe": "$CAFE", "stranger_not_approved": "$STRANGER" },
  "policy_commitment": "$COMMITMENT",
  "wallet_wasm_hash": "$WALLET_WASM_HASH"
}
JSON

echo
echo "verifier   $VERIFIER"
echo "wallet     $WALLET"
echo "commitment $COMMITMENT"
echo "Wrote agent/.env (agent), agent/owner.env and policy.json (owner, private), deployments/$NETWORK.local.json."
echo "Next: scripts/demo.sh"
