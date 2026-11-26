#!/usr/bin/env bash
# Build the floor program for Solana (WSL). Usage: bash programs/floor/build.sh [out-dir]
set -euo pipefail
cd "$(dirname "$0")"
. "$HOME/.cargo/env"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
OUT="${1:-$HOME/bats-deploy}"
CARGO_TARGET_DIR="$HOME/bats-target" cargo build-sbf --sbf-out-dir "$OUT"
ls -l "$OUT"/bats_floor.so
