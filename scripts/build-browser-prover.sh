#!/usr/bin/env bash
# Builds the prover the dashboard runs in the browser, from zk/browser.
# The result is in the repo, so the site builds without Rust. Run this again
# after any change in zk/, then run the web tests.
set -euo pipefail
cd "$(dirname "$0")/.."
rustup target add wasm32-unknown-unknown >/dev/null
export RUSTFLAGS="--remap-path-prefix=$HOME=~ --remap-path-prefix=$PWD=."
cargo build --release --target wasm32-unknown-unknown --manifest-path zk/browser/Cargo.toml
cp zk/browser/target/wasm32-unknown-unknown/release/rua_prover.wasm web/src/agent/prover.wasm
