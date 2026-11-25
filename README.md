# BATS v3 — a SOL floor for any Solana token

| Part | Path | Status |
| --- | --- | --- |
| Floor program (Pinocchio) | `programs/floor` | Deployed on devnet: `DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2` |
| SDK | `packages/sdk` | PDAs, all 11 instruction builders, decoders, quote math, action helpers |
| CLI | `scripts/bats.ts` | Every instruction + `test-mint` + `show` |
| Launchpad (Meteora DBC 1.5.13) | `packages/launch`, `scripts/launchpad.ts` | Devnet config `D8XUuP48zGhPV4V2weQANziAAXiGYy7cwXahfUpWXYMs`. One-tx launch (pool + vault + escrow, 891 bytes) |
| Web app (Next.js 16) | `apps/web` | `/`, `/t/[mint]` (attach, back, redeem, borrow, repay, extend), `/launch` (+ `POST /api/launch`, `/api/metadata`), `/creator`, `/ledger` |
| Keeper: settle | `apps/keeper/settle.ts` | Works; run every 10 min |
| Keeper: fee routing | `apps/keeper/fees.ts` | Works: claims DBC partner fees and deposits the floor share in one tx; appends to `ledger.jsonl` |
| Creator claims (hSOL) · DAMM v2 fees after graduation · indexer · bots · privacy | — | Not built yet (port from the v1 repo: `services/keeper/src/graduated.ts`, `services/bots`, `workers/ingest`) |

## Devnet launchpad, verified (program `DX4B…qe2`)

- **Script launch:** `BTWO` (50% floor share) went out in one 1,018-byte transaction: pool, vault with creator recorded, and escrow.
- **Buy and fees:** a 0.3 SOL curve buy produced 0.0024 SOL in fees. The keeper claimed them and deposited 0.0012 SOL into the vault in the same transaction.
- **Web launch:** `POST /api/launch` built a transaction signed by the mint and the launch authority. The creator wallet signed it last and it landed.
- **Borrow and repay** against a launched token were verified on the previous program build. The loan code didn't change.

Devnet keys live in WSL `~/bats-keys/`: `bats_floor_v2-keypair.json` (program) and `launch-authority.json` (`HHuCCYyGEBX9iSVf3ApaqToigpybwrUdSJtjuau1RFt1`). The web server reads `LAUNCH_AUTHORITY_KEY` from `apps/web/.env.local`, which is gitignored.

## Commands

```bash
pnpm build:program                              # cargo build-sbf in WSL, copies .so to programs/floor/target/deploy
pnpm test:program                               # Rust invariant test (200 × 500 random ops)
pnpm --filter @bats/sdk test                    # 21 LiteSVM tests covering the guide's checklist (runs in WSL)
wsl -d Ubuntu -- bash scripts/devnet.sh show <mint>       # CLI on devnet with ~/.config/solana/id.json
wsl -d Ubuntu -- bash apps/keeper/devnet.sh --once        # settle keeper on devnet
cd apps/web && pnpm dev                         # web app (copy .env.example to .env.local)
```

The program keypair lives at `~/bats-keys/bats_floor-keypair.json` inside WSL, deliberately outside OneDrive and the repo. The pre-commit key guard runs from `.githooks/` (`git config core.hooksPath .githooks`).

## Before mainnet

1. Get the `.so` reviewed or audited. It is unaudited; the cap limits losses.
2. Deploy with a fresh program keypair, run `init-config <squads-treasury> 25 <launch-authority>`, then `set-admin <squads>` and `solana program set-upgrade-authority … --new-upgrade-authority <squads>`.
3. Set `NEXT_PUBLIC_RPC_URL` to a Helius mainnet URL and `NEXT_PUBLIC_CHAIN=solana:mainnet`.
