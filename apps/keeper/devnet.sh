#!/usr/bin/env bash
# Run the settle keeper under WSL against devnet, using the local Solana CLI wallet as the keeper key.
# Usage: wsl -d Ubuntu -- bash apps/keeper/devnet.sh [--once]
set -euo pipefail
cd "$(dirname "$0")"
NODE="${NODE:-$HOME/.node24/bin/node}"
KEEPER_KEY="$("$NODE" -e 'const b=require("bs58");const k=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log((b.default||b).encode(Uint8Array.from(k)))' "${SOLANA_KEYPAIR:-$HOME/.config/solana/id.json}")"
# Devnet: the CLI wallet is the keeper and the fee router (DBC feeClaimer).
export KEEPER_KEY RPC_URL="${RPC_URL:-https://api.devnet.solana.com}" DBC_CONFIG="${DBC_CONFIG:-D8XUuP48zGhPV4V2weQANziAAXiGYy7cwXahfUpWXYMs}"
# Usage: devnet.sh [settle.ts|fees.ts] [--once]
if [[ "${1:-}" == *.ts ]]; then S="$1"; shift; else S=settle.ts; fi
exec "$NODE" "$S" "$@"
