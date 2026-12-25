#!/usr/bin/env bash
# Guard tests for scripts/start.sh. They use stub tools and local fake RPC
# servers, so they need only bash, node and curl, and never touch a network.
#   S-01 refuses a mainnet passphrase
#   S-02 refuses an RPC that is not testnet
#   S-03 reuses a working deployment, redeploys with --fresh or when it is gone
#   S-04 a failed run stops only what it started
#   S-05 names tools that are too old, installs the agent's packages before deploying
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d)
PIDS=()
trap 'kill "${PIDS[@]}" 2>/dev/null || true; rm -rf "$WORK"' EXIT

pass=0
ok() { echo "ok   $1"; pass=$((pass + 1)); }
fail() { echo "FAIL $1"; echo "$2" | sed 's/^/     /'; exit 1; }
expect_refusal() { # <name> <text the refusal must contain> <output> <exit code>
  [ "$4" -ne 0 ] && grep -q "$2" <<<"$3" && ok "$1" || fail "$1" "$3"
}

# Stub tools with versions that pass preflight. The stub stellar answers
# "status" with success unless STUB_WALLET_GONE is set.
mkdir -p "$WORK/bin"
cat >"$WORK/bin/stellar" <<'SH'
#!/usr/bin/env bash
[ "$1" = --version ] && { echo "stellar 30.1.0"; exit 0; }
if [ "$1 $2 $3" = "contract id asset" ]; then
  if [ "$5" = native ]; then echo CNATIVE; else echo CUSDC; fi
  exit 0
fi
[ "${*: -1}" = status ] && [ -z "${STUB_WALLET_GONE:-}" ] && exit 0
exit 1
SH
printf '#!/bin/sh\necho "rustc ${STUB_RUSTC:-1.93.0}"\n' >"$WORK/bin/rustc"
printf '#!/bin/sh\necho wasm32v1-none\n' >"$WORK/bin/rustup"
printf '#!/bin/sh\nexit 0\n' >"$WORK/bin/cargo"
chmod +x "$WORK/bin/"*
export PATH="$WORK/bin:$PATH"

# A fake RPC that answers getNetwork with the given passphrase. Started in
# this shell, not a subshell, so the EXIT trap can stop it.
fake_rpc() { # <passphrase> <name>
  node -e '
    const http = require("http");
    const s = http.createServer((q, r) => { r.setHeader("content-type", "application/json");
      r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { passphrase: process.argv[1] } })); });
    s.listen(0, "127.0.0.1", () => console.log(s.address().port));' "$1" >"$WORK/port.$2" 2>/dev/null &
  PIDS+=($!)
  for _ in $(seq 1 50); do [ -s "$WORK/port.$2" ] && break; sleep 0.1; done
}
fake_rpc "Test SDF Network ; September 2015" testnet
fake_rpc "Public Global Stellar Network ; September 2015" mainnet
TESTNET_RPC="http://127.0.0.1:$(cat "$WORK/port.testnet")"
MAINNET_RPC="http://127.0.0.1:$(cat "$WORK/port.mainnet")"

# A copy of the repo's scripts with deploy.sh replaced by a stub that only
# leaves a marker, so no test can deploy anything.
mkdir -p "$WORK/repo/scripts" "$WORK/repo/deployments" "$WORK/repo/agent/node_modules" "$WORK/repo/mandates"
cp "$ROOT/scripts/start.sh" "$ROOT/scripts/lib.sh" "$WORK/repo/scripts/"
printf '#!/bin/sh\ntouch deployed\n' >"$WORK/repo/scripts/deploy.sh"
chmod +x "$WORK/repo/scripts/deploy.sh"
cd "$WORK/repo"
W=CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
printf '{\n  "wallet": "%s",\n  "verifier": "CB"\n}\n' "$W" >deployments/testnet.local.json
printf 'WALLET_ID=%s\nTOKEN_ID=CNATIVE\nNETWORK_PASSPHRASE=Test SDF Network ; September 2015\n' "$W" >agent/.env
: >agent/owner.env
echo '{}' >prover.json

run() { set +e; out=$(RUA_START_STOP_AFTER=deploy "$@" 2>&1); code=$?; set -e; }

# S-01
run env NETWORK_PASSPHRASE="Public Global Stellar Network ; September 2015" RPC_URL="$TESTNET_RPC" scripts/start.sh
expect_refusal "S-01 refuses a mainnet passphrase" "not the testnet passphrase" "$out" "$code"
run env NETWORK=mainnet RPC_URL="$TESTNET_RPC" scripts/start.sh
expect_refusal "S-01 refuses NETWORK=mainnet" "testnet only" "$out" "$code"
sed -i.bak 's/^NETWORK_PASSPHRASE=.*/NETWORK_PASSPHRASE=Public Global Stellar Network ; September 2015/' agent/.env
run env RPC_URL="$TESTNET_RPC" scripts/start.sh
expect_refusal "S-01 refuses an agent/.env set up for mainnet" "another network" "$out" "$code"
sed -i.bak 's/^NETWORK_PASSPHRASE=.*/NETWORK_PASSPHRASE=Test SDF Network ; September 2015/' agent/.env

# S-02
run env RPC_URL="$MAINNET_RPC" scripts/start.sh
expect_refusal "S-02 refuses an RPC that answers with mainnet" "not Stellar testnet" "$out" "$code"
run env RPC_URL="http://127.0.0.1:9" scripts/start.sh
expect_refusal "S-02 refuses an RPC it cannot reach" "cannot reach RPC" "$out" "$code"
[ ! -e deployed ] || fail "S-01/S-02 nothing deployed after a refusal" "deploy ran"

# S-03
run env RPC_URL="$TESTNET_RPC" scripts/start.sh
[ "$code" -eq 0 ] && grep -q "reusing wallet $W" <<<"$out" && [ ! -e deployed ] && ok "S-03 reuses a working deployment" || fail "S-03 reuse" "$out"
run env RPC_URL="$TESTNET_RPC" scripts/start.sh --fresh
[ "$code" -eq 0 ] && [ -e deployed ] && ok "S-03 --fresh deploys again" || fail "S-03 --fresh" "$out"
rm -f deployed
run env RPC_URL="$TESTNET_RPC" STUB_WALLET_GONE=1 scripts/start.sh
[ "$code" -eq 0 ] && [ -e deployed ] && ok "S-03 deploys when the old wallet no longer answers" || fail "S-03 gone" "$out"
rm -f deployed

run env RPC_URL="$TESTNET_RPC" scripts/start.sh --usdc
[ "$code" -eq 0 ] && [ -e deployed ] && ok "S-03 --usdc does not reuse a wallet that holds XLM" || fail "S-03 usdc" "$out"
rm -f deployed
sed -i.bak 's/^TOKEN_ID=.*/TOKEN_ID=CUSDC/' agent/.env
run env RPC_URL="$TESTNET_RPC" scripts/start.sh --usdc
[ "$code" -eq 0 ] && [ ! -e deployed ] && ok "S-03 --usdc reuses a USDC wallet" || fail "S-03 usdc reuse" "$out"
sed -i.bak 's/^TOKEN_ID=.*/TOKEN_ID=CNATIVE/' agent/.env
run env RPC_URL="$TESTNET_RPC" RUA_ASSET=eur scripts/start.sh
expect_refusal "S-03 refuses a token it does not know" "must be xlm or usdc" "$out" "$code"

# S-04: a service this run started is stopped on failure, its PID file removed,
# and a process it did not start keeps running.
sleep 300 2>/dev/null &
OTHER=$!
PIDS+=("$OTHER")
SERVE='require("http").createServer((q,r)=>r.end(JSON.stringify({wallet:process.argv[2]}))).listen(+process.argv[1],"127.0.0.1")'
PORT=$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')
set +e
out=$(timeout 30 bash -c '
  source scripts/lib.sh
  trap stop_ours EXIT
  start_service prover '"$PORT"' wallet '"$W"' .run/test.log node -e '"'$SERVE'"' '"$PORT $W"'
  cat .run/prover.pid
  die "simulated failure"' 2>&1)
code=$?
set -e
pid=$(head -1 <<<"$out")
sleep 0.3
[ "$code" -ne 0 ] && grep -q "simulated failure" <<<"$out" && ! kill -0 "$pid" 2>/dev/null && [ ! -e .run/prover.pid ] &&
  kill -0 "$OTHER" && ok "S-04 a failed run stops only what it started" || fail "S-04 cleanup" "$out"

# S-04: a port held by something else is refused, and that process is left alone.
node -e "$SERVE" "$PORT" "CSOMEONEELSE" 2>/dev/null &
STRANGER=$!
PIDS+=("$STRANGER")
for _ in $(seq 1 50); do curl -s "127.0.0.1:$PORT" >/dev/null && break; sleep 0.1; done
set +e
out=$(timeout 30 bash -c 'source scripts/lib.sh; trap stop_ours EXIT; start_service prover '"$PORT"' wallet '"$W"' .run/test.log sleep 1' 2>&1)
code=$?
set -e
expect_refusal "S-04 refuses a port held by another service" "is taken by something" "$out" "$code"
kill -0 "$STRANGER" || fail "S-04 other service still running" "it was stopped"

# S-04: a run that only reused services has nothing of its own to stop.
set +e
out=$(bash -c 'set -euo pipefail; source scripts/lib.sh; trap stop_ours EXIT; start_service prover '"$PORT"' wallet CSOMEONEELSE .run/test.log sleep 1' 2>&1)
code=$?
set -e
[ "$code" -eq 0 ] && grep -q "reusing the prover" <<<"$out" && kill -0 "$STRANGER" && ok "S-04 a run that only reuses services ends cleanly" || fail "S-04 reuse" "$out"

# S-05: tools too old to build the contracts are named before anything starts.
run env STUB_RUSTC=1.92.0 RPC_URL="$TESTNET_RPC" scripts/start.sh
expect_refusal "S-05 names a Rust version that is too old" "need 1.93.0 or later" "$out" "$code"

# S-05: a fresh clone has no agent packages, and deploying needs them.
printf '#!/bin/sh\n[ "$1" = ci ] && mkdir -p node_modules\nexit 0\n' >"$WORK/bin/npm"
chmod +x "$WORK/bin/npm"
printf '#!/bin/sh\n[ -d agent/node_modules ] || { echo "no agent packages"; exit 1; }\ntouch deployed\n' >scripts/deploy.sh
rmdir agent/node_modules
rm -f deployed
run env RPC_URL="$TESTNET_RPC" scripts/start.sh --fresh
[ "$code" -eq 0 ] && [ -e deployed ] && ok "S-05 installs the agent's packages before deploying" || fail "S-05 packages" "$out"

echo "$pass passed"
