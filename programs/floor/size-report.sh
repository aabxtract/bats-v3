#!/usr/bin/env bash
# What makes the program big: builds once with debug symbols (never deployed) and lists the largest functions.
set -euo pipefail
cd "$(dirname "$0")"
. "$HOME/.cargo/env"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
CARGO_TARGET_DIR="$HOME/bats-target-dbg" cargo build-sbf --debug --sbf-out-dir /tmp/bats-dbg >/dev/null 2>&1 || true
SO=$(ls /tmp/bats-dbg/*.so 2>/dev/null | head -1)
[ -n "$SO" ] || SO=$(find "$HOME/bats-target-dbg" -name 'bats_floor.so' | head -1)
BIN=$(ls -d "$HOME"/.cache/solana/*/platform-tools/llvm/bin | head -1)
echo "debug build: $SO ($(stat -c%s "$SO") bytes)"
"$BIN/llvm-readelf" -s -W -C "$SO" | awk '$4=="FUNC" {sz=$3; $1=$2=$3=$4=$5=$6=$7=""; print sz, $0}' | sort -rn | head -30
echo "total FUNC bytes by crate:"
"$BIN/llvm-readelf" -s -W -C "$SO" | awk '$4=="FUNC" {n=$8; for(i=9;i<=NF;i++) n=n" "$i; c="other"; if (n ~ /core::fmt|fmt::/) c="core::fmt"; else if (n ~ /__(div|mul|udiv|umod|mod|fix|float|add|sub|cmp|neg|ashl|lshr)/) c="compiler-builtins (u128/f64 math)"; else if (n ~ /pinocchio/) c="pinocchio"; else if (n ~ /bats_floor/) c="bats_floor"; else if (n ~ /core::/) c="core (other)"; s[c]+=$3} END {for (k in s) printf "%7d  %s\n", s[k], k}' | sort -rn
