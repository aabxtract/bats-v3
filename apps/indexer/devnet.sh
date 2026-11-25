#!/usr/bin/env bash
# Run the indexer under WSL against devnet. Secrets (HELIUS_WEBHOOK_SECRET) come from the repo-root .env.
# The DB lives in WSL home: SQLite locking is unreliable on /mnt/c (OneDrive) and across Windows/WSL.
# Usage: wsl -d Ubuntu -- bash apps/indexer/devnet.sh
set -euo pipefail
cd "$(dirname "$0")"
NODE="${NODE:-$HOME/.node24/bin/node}"
mkdir -p "$HOME/bats-data"
export RPC_URL="${RPC_URL:-https://api.devnet.solana.com}" PORT="${PORT:-8788}" DB_PATH="${DB_PATH:-$HOME/bats-data/bats.db}"
exec "$NODE" --no-warnings --env-file=../../.env src/server.ts
