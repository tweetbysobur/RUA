# Shared helpers for start.sh, deploy.sh and demo.sh. Source it, do not run it.
# shellcheck shell=bash

TESTNET_PASSPHRASE="Test SDF Network ; September 2015"
RUN_DIR="${RUN_DIR:-.run}"
# The wallet holds friendbot XLM by default. RUA_ASSET=usdc (start.sh --usdc)
# makes it hold Circle's testnet USDC instead: 7 decimals, no real value.
# https://developers.circle.com/stablecoins/usdc-contract-addresses
USDC_ASSET="USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
# PIDs this run started. Only these are ever stopped.
OUR_PIDS=()

die() { echo "rua: $*" >&2; exit 1; }

# The wallet token this run uses, as the Stellar CLI names it.
asset_id() {
  case "${RUA_ASSET:-xlm}" in
    xlm) echo native ;;
    usdc) echo "$USDC_ASSET" ;;
    *) die "RUA_ASSET must be xlm or usdc (RUA_ASSET=$RUA_ASSET)" ;;
  esac
}
asset_symbol() { if [ "${RUA_ASSET:-xlm}" = usdc ]; then echo USDC; else echo XLM; fi; }

# Version a.b.c >= wanted a.b.c
version_at_least() {
  local have=$1 want=$2
  [ "$(printf '%s\n%s\n' "$want" "$have" | sort -V | head -1)" = "$want" ]
}

# need <command> <minimum version or -> <version command> <install hint>
need() {
  local cmd=$1 min=$2 version_cmd=$3 hint=$4
  command -v "$cmd" >/dev/null || die "missing $cmd. Install: $hint"
  [ "$min" = - ] && return 0
  local have
  have=$($version_cmd 2>/dev/null | grep -oE '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -1)
  [ -n "$have" ] || die "could not read the $cmd version. Install: $hint"
  version_at_least "$have" "$min" || die "$cmd $have is too old, need $min or later. Install: $hint"
}

preflight() {
  need rustc 1.93.0 "rustc --version" "rustup update stable, or https://rustup.rs if you have no Rust"
  need cargo - - "https://rustup.rs"
  if command -v rustup >/dev/null; then
    rustup target list --installed 2>/dev/null | grep -qx wasm32v1-none || die "missing the wasm32v1-none target. Install: rustup target add wasm32v1-none"
  fi
  need node 22.12.0 "node --version" "Node 22.12 or later from https://nodejs.org"
  need npm - - "comes with Node"
  need stellar 30.0.0 "stellar --version" "https://developers.stellar.org/docs/tools/cli/install-cli"
  need curl - - "your system package manager"
  need sha256sum - - "coreutils (on a Mac: brew install coreutils)"
  need timeout - - "coreutils (on a Mac: brew install coreutils)"
}

# Stops unless every network setting points at Stellar testnet.
guard_network() {
  [ "${NETWORK:-testnet}" = testnet ] || die "RUA runs on testnet only (NETWORK=$NETWORK)"
  if [ -n "${NETWORK_PASSPHRASE:-}" ] && [ "$NETWORK_PASSPHRASE" != "$TESTNET_PASSPHRASE" ]; then
    die "NETWORK_PASSPHRASE is not the testnet passphrase. Stopping."
  fi
  local file
  for file in agent/.env agent/owner.env; do
    [ -f "$file" ] || continue
    local p
    p=$(sed -n 's/^NETWORK_PASSPHRASE=//p' "$file")
    [ -z "$p" ] || [ "$p" = "$TESTNET_PASSPHRASE" ] || die "$file is set up for another network. Stopping."
  done
  local rpc=${RPC_URL:-https://soroban-testnet.stellar.org} answer passphrase
  answer=$(curl -sS --max-time 20 -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getNetwork"}' "$rpc") || die "cannot reach RPC at $rpc"
  passphrase=$(printf %s "$answer" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).result.passphrase??"")}catch{}})')
  [ "$passphrase" = "$TESTNET_PASSPHRASE" ] || die "RPC at $rpc is not Stellar testnet. Stopping."
}

# health_field <port> <json field>: prints the field from /health, or nothing.
health_field() {
  curl -s --max-time 2 "http://127.0.0.1:$1/health" 2>/dev/null |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s)[process.argv[1]]??""))}catch{}})' "$2"
}

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# start_service <name> <port> <health field> <expected value> <log file> <command...>
# Reuses a matching service already on the port, refuses a port taken by
# something else, and otherwise starts the command with a PID file in .run/.
start_service() {
  local name=$1 port=$2 field=$3 expect=$4 log=$5
  shift 5
  mkdir -p "$RUN_DIR"
  if port_busy "$port"; then
    if [ "$(health_field "$port" "$field")" = "$expect" ]; then
      echo "rua: reusing the $name already running on port $port"
      return 0
    fi
    die "port $port is taken by something that is not this wallet's $name. Free it and run again."
  fi
  "$@" >"$log" 2>&1 &
  local pid=$!
  OUR_PIDS+=("$pid")
  echo "$pid" >"$RUN_DIR/$name.pid"
  local _
  for _ in $(seq 1 100); do
    [ "$(health_field "$port" "$field")" = "$expect" ] && return 0
    kill -0 "$pid" 2>/dev/null || die "$name stopped while starting. Log: $log"
    sleep 0.2
  done
  die "$name did not answer on port $port. Log: $log"
}

# Stops only the processes this run started and removes their PID files.
stop_ours() {
  # A Mac has bash 3.2, where an empty list counts as unset.
  [ "${#OUR_PIDS[@]}" -gt 0 ] || return 0
  local pid file
  for pid in "${OUR_PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${OUR_PIDS[@]}"; do wait "$pid" 2>/dev/null || true; done
  for file in "$RUN_DIR"/*.pid; do
    [ -f "$file" ] || continue
    for pid in "${OUR_PIDS[@]}"; do
      if [ "$(cat "$file")" = "$pid" ]; then rm -f "$file"; break; fi
    done
  done
  OUR_PIDS=()
}
