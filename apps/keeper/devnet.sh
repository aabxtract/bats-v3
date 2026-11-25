#!/usr/bin/env bash
# Run the keeper under WSL against devnet, using the local Solana CLI wallet as keeper + fee router.
# Usage: wsl -d Ubuntu -- bash apps/keeper/devnet.sh [--once [settle|route|payout]]
set -euo pipefail
cd "$(dirname "$0")"
NODE="${NODE:-$HOME/.node24/bin/node}"
KEEPER_KEY="$("$NODE" -e 'const b=require("bs58");const k=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log((b.default||b).encode(Uint8Array.from(k)))' "${SOLANA_KEYPAIR:-$HOME/.config/solana/id.json}")"
export KEEPER_KEY RPC_URL="${RPC_URL:-https://api.devnet.solana.com}" DBC_CONFIG="${DBC_CONFIG:-D8XUuP48zGhPV4V2weQANziAAXiGYy7cwXahfUpWXYMs}"
export DB_PATH="${DB_PATH:-$HOME/bats-data/bats.db}"
exec "$NODE" --no-warnings src/main.ts "$@"
