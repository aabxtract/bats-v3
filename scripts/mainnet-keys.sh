#!/usr/bin/env bash
# Create the mainnet keypairs once, in WSL only (never in the repo or OneDrive). Prints public keys only.
# Back up ~/bats-keys/mainnet offline (USB/password manager): they exist nowhere else.
set -euo pipefail
KG="$HOME/.local/share/solana/install/active_release/bin/solana-keygen"
D="$HOME/bats-keys/mainnet"
mkdir -p "$D" && chmod 700 "$D"
for k in deployer keeper launch-authority; do
  [ -f "$D/$k.json" ] || "$KG" new --no-bip39-passphrase -s -o "$D/$k.json" >/dev/null
  chmod 600 "$D/$k.json"
  printf '%-17s %s\n' "$k" "$("$KG" pubkey "$D/$k.json")"
done
