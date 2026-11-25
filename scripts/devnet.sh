#!/usr/bin/env bash
# Run the BATS CLI under WSL against devnet with the local Solana CLI wallet.
# Usage (from Windows): wsl -d Ubuntu -- bash scripts/devnet.sh <cmd> [args]
set -euo pipefail
cd "$(dirname "$0")"
export SOLANA_KEYPAIR="${SOLANA_KEYPAIR:-$HOME/.config/solana/id.json}"
export RPC_URL="${RPC_URL:-https://api.devnet.solana.com}"
export LAUNCH_AUTHORITY_KEYPAIR="${LAUNCH_AUTHORITY_KEYPAIR:-$HOME/bats-keys/launch-authority.json}"
NODE="${NODE:-$HOME/.node24/bin/node}"
# First arg may name another script: devnet.sh launchpad.ts launch ...
if [[ "${1:-}" == *.ts ]]; then S="$1"; shift; else S=bats.ts; fi
exec "$NODE" "$S" "$@"
