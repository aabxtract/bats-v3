# BATS v3 — a SOL floor for any Solana token

> **Long Tail hackathon (CoinGecko API × Superteam), AI Agents track: [BATS Floor Guard](apps/guard/README.md).**
> An agent that reads CoinGecko market data and borrows against a token's BATS floor instead of panic-selling, repays on
> recovery, and redeems when the market drops below the floor. Built from 1 Dec 2026 in `apps/guard`, `packages/gecko`
> and new MCP tools in `apps/mcp`. Setup, "How CoinGecko API is used" and "How Solana is used" are in
> [apps/guard/README.md](apps/guard/README.md).
>
> Market data: [Data by CoinGecko API](https://www.coingecko.com/en/api?utm_source=bats&utm_medium=referral) · On-chain data provided by GeckoTerminal.

| Part | Path | Status |
| --- | --- | --- |
| Floor program (Pinocchio) | `programs/floor` | Deployed on devnet: `DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2` |
| SDK | `packages/sdk` | PDAs, all 11 instruction builders, decoders, quote math, action helpers |
| CLI | `scripts/bats.ts` | Every instruction + `test-mint` + `show` |
| Launchpad (Meteora DBC 1.5.13) | `packages/launch`, `scripts/launchpad.ts` | Devnet config `D8XUuP48zGhPV4V2weQANziAAXiGYy7cwXahfUpWXYMs`. One-tx launch (pool + vault + escrow, 891 bytes) |
| Web app (Next.js 16) | `apps/web` | `/`, `/t/[mint]` (attach, back, redeem, borrow, repay, extend), `/launch` (+ `POST /api/launch`, `/api/metadata`), `/creator`, `/ledger` |
| Indexer | `apps/indexer` | Catch-up indexer for the floor program (cursor-based, Helius webhook as a nudge) into SQLite; read API: `/vaults`, `/vaults/:mint` (history, loans, events), `/events`, `/ledger`, `/creators/:wallet` |
| DB | `packages/db` | One SQLite file (`node:sqlite`) shared by indexer + keeper: events, vaults, loans, floor_history, ledger |
| Keeper | `apps/keeper` | One runner: settle (10 min), route curve fees + DAMM v2 LP fees after graduation (15 min), creator payouts (hourly). Every action goes to the ledger |
| Not built yet | — | hSOL staking of held creator share (mainnet-only stake pool), Telegram/X bots, private loans, mainnet |

## Devnet launchpad, verified (program `DX4B…qe2`)

- **Script launch:** `BTWO` (50% floor share) went out in one 1,018-byte transaction: pool, vault with creator recorded, and escrow.
- **Buy and fees:** a 0.3 SOL curve buy produced 0.0024 SOL in fees. The keeper claimed them and deposited 0.0012 SOL into the vault in the same transaction.
- **Web launch:** `POST /api/launch` built a transaction signed by the mint and the launch authority. The creator wallet signed it last and it landed.
- **Borrow and repay** against a launched token were verified on the previous program build. The loan code didn't change.

Devnet keys live in WSL `~/bats-keys/`: `bats_floor_v2-keypair.json` (program) and `launch-authority.json` (`HHuCCYyGEBX9iSVf3ApaqToigpybwrUdSJtjuau1RFt1`). The web server reads `LAUNCH_AUTHORITY_KEY` from `apps/web/.env.local`, which is gitignored.

## Hosting (Cloudflare, devnet)

| What | Where | Deploys |
| --- | --- | --- |
| Web app | https://bats-v3-web.fulcrum-waitlist.workers.dev (Worker `bats-v3-web`, OpenNext) | `.github/workflows/deploy-web.yml` on push |
| Indexer API + Helius webhook + keeper crons + Telegram bot | https://bats-v3.fulcrum-waitlist.workers.dev (Worker `bats-v3`, D1 `bats-v3`) | `.github/workflows/deploy-worker.yml` on push |
| Telegram | `@BATSpad_bot` -> `/telegram/webhook` on `bats-v3` | Webhook is set once with `setWebhook` |

Secrets live only in Cloudflare (`wrangler secret put`) and in the GitHub secret `CLOUDFLARE_API_TOKEN`:
- `bats-v3`: `RPC_URL`, `KEEPER_KEY`, `HELIUS_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`
- `bats-v3-web`: `RPC_URL`, `LAUNCH_AUTHORITY_KEY`

## Indexer + keeper, verified on devnet

- **Indexer:** backfilled the whole program (5 txs, 4 events, 2 vaults). A wrong webhook secret gets 401. A live `back` was indexed as soon as the webhook nudge arrived, with a new floor snapshot.
- **Keeper, curve fees:** routed 0.0016 SOL of fees (floor +0.0008), then paid the creator their 0.0008, leaving 0 owed.
- **Keeper, after graduation:** a test curve (`D9A9…iBXC`, graduates at ~0.22 SOL) was completed with a partial-fill buy and migrated to DAMM v2. After a DAMM v2 buy and sell, the keeper claimed 0.00056 SOL of LP fees from its locked position and deposited half into the floor. No token-side fees accrued, because the pool collects fees in SOL.

Run both under WSL with the DB in WSL home (SQLite locking is unreliable on OneDrive and across Windows/WSL):

```bash
wsl -d Ubuntu -- bash apps/indexer/devnet.sh            # :8788, reads HELIUS_WEBHOOK_SECRET from .env
wsl -d Ubuntu -- bash apps/keeper/devnet.sh             # or --once [settle|route|payout]
```

To get webhooks, point a Helius webhook (account address = the program ID, raw or enhanced type) at `https://<indexer-host>/webhooks/helius` with the auth header set to `HELIUS_WEBHOOK_SECRET`. Without it, the indexer polls every 60 s.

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
