# BATS — a SOL floor for any Solana token

> **Long Tail hackathon (CoinGecko API × Superteam), AI Agents track: [BATS Floor Guard](apps/guard/README.md).**
> Market data: [Data by CoinGecko API](https://www.coingecko.com/en/api?utm_source=bats&utm_medium=referral) · On-chain data provided by GeckoTerminal.

Every Solana token eventually dumps, and the people who need cash sell at the bottom. BATS fixes that with a **floor**:
real SOL locked in an on-chain vault under a token, so the token can never be worth less than that amount in total.

Anyone can attach a floor to an existing token, or launch a new token with one in a single transaction. Holders then get
three things they never had before:

1. **A guaranteed exit** — burn tokens any time for their share of the locked SOL (minus a 2% fee).
2. **A loan instead of a sale** — borrow up to 90% of the floor value of your tokens. No interest, no price oracle, no
   liquidation. If you never repay, you keep the SOL and the collateral is burned at expiry.
3. **Privacy** — loans and payouts can go through [Helius Solana Privacy Rings](https://www.helius.dev), so the balance
   and the transfer stay hidden while the loan itself is still on-chain.

The floor only goes up. Every instruction in the program either raises it, leaves it unchanged, or pays out *below* it —
never above.

---

## Contents

1. [How the floor works](#how-the-floor-works)
2. [Repository map](#repository-map)
3. [Architecture](#architecture)
4. [The floor program](#1-floor-program--programsfloor)
5. [The SDK](#2-sdk--packagessdk)
6. [The launchpad](#3-launchpad--packageslaunch)
7. [The web app](#4-web-app--appsweb)
8. [The indexer](#5-indexer--appsindexer)
9. [The keeper](#6-keeper--appskeeper)
10. [The database](#7-database--packagesdb)
11. [Floor Guard, the AI agent](#8-floor-guard-the-ai-agent--appsguard)
12. [The MCP server](#9-mcp-server--appsmcp)
13. [The Telegram bot](#10-telegram-bot--appsbots)
14. [Cloudflare Workers](#11-cloudflare-workers--workers)
15. [CLI and scripts](#12-cli-and-scripts--scripts)
16. [Privacy](#privacy)
17. [Quick start](#quick-start)
18. [Commands](#commands)
19. [Tests](#tests)
20. [Environment variables](#environment-variables)
21. [Hosting and deploys](#hosting-and-deploys)
22. [Verified on devnet](#verified-on-devnet)
23. [Before mainnet](#before-mainnet)
24. [Known risks](#known-risks)

---

## How the floor works

```
floor per token  =  backing / supply

backing  =  SOL in the vault above rent  +  outstanding loan debt
supply   =  the mint's total supply (burns lower it; pool-held tokens count)
```

Because debt counts as backing, taking a loan cannot push the floor down — and because every fee that is not owed to the
treasury or the creator stays in the vault, every action pushes the floor **up**.

| Action | What happens | Effect on floor |
| --- | --- | --- |
| **Attach / deposit** | Anyone sends SOL to a token's vault | Up |
| **Redeem** | Burn tokens for their share of the SOL, minus 2% | Up (the fee stays) |
| **Borrow** | Lock tokens as collateral, receive up to 90% of their floor value | Up (1% of the 2% fee stays) |
| **Repay** | Send the principal + 2% fee back, get the tokens unlocked | Unchanged |
| **Extend** | Push the expiry out, pay a 2% fee on the principal | Up |
| **Settle (after expiry)** | Collateral is burned, the debt is written off | Up |

**Limits, enforced on-chain:** max 90% loan-to-value · max 50% of the vault's backing can be debt at once · loan terms
from 1 day to 30 days · no liquidations, ever.

**Lending pools.** Each token also has an optional pool where lenders deposit SOL for shares and earn 1% of the 2% fee
on pool loans. Pool loans use the same terms but do not touch the vault's debt, so they never move the floor.

Full fee and risk notes: [`MAINNET.md`](MAINNET.md) · program source of truth: [`programs/floor/src/lib.rs`](programs/floor/src/lib.rs)
(header comment).

---

## Repository map

| Path | What it is |
| --- | --- |
| `programs/floor` | The on-chain program (Rust, Pinocchio): vaults, loans, lending pools. Deployed on devnet. |
| `packages/sdk` | TypeScript SDK: PDAs, account decoders, quote math, all instruction builders. |
| `packages/launch` | Launchpad logic: Meteora DBC bonding-curve config + one-transaction launch. |
| `packages/db` | SQLite/D1 schema and queries shared by the indexer and the keeper. |
| `packages/gecko` | CoinGecko API client: token, pools, OHLCV candles, trending, batch prices, candle math. |
| `packages/agent` | `@bats/agent` — the same BATS operations as a library for AI agents. |
| `apps/web` | The website (Next.js 16): home, borrow, lend, launch, token pages, creator payouts, docs. |
| `apps/indexer` | Reads the program's transactions into the DB and serves a read API + Helius webhook. |
| `apps/keeper` | The automated jobs: settle expired loans, route curve/LP fees, pay creators. |
| `apps/guard` | **Floor Guard** — the autonomous agent that borrows instead of panic-selling. |
| `apps/mcp` | MCP server so Claude/Cursor can borrow, repay, scout and get market advice. |
| `apps/bots` | Telegram bot commands and the devnet points campaign. |
| `workers/bats` | One Cloudflare Worker: indexer API + webhook + keeper crons + Telegram (D1 database). |
| `workers/home` | Placeholder worker that redirects the domain until mainnet. |
| `scripts` | CLI (`bats.ts`), launchpad CLI, cluster helpers, key management, privacy demos. |
| `.githooks` | Pre-commit guard that blocks Solana secret keys and `.env` files from being committed. |
| `.github/workflows` | Deploy workflows: web, worker, mainnet (manual), private payouts. |

---

## Architecture

```
                    ┌───────────────────────────── Solana ─────────────────────────────┐
                    │  programs/floor (devnet DX4B…qe2)                               │
                    │   vaults · loans · lending pools · config                       │
                    └───────────────▲──────────────────────▲──────────────────────────┘
                                    │                      │
        writes ─────────────────────┤                      ├────────── reads / signs
                                    │                      │
     ┌──────────────┐      ┌────────┴────────┐      ┌──────┴───────┐       ┌──────────────┐
     │ Helius       │────▶ │ apps/indexer    │      │ apps/keeper  │       │ apps/web     │
     │ webhook      │      │ catch-up + API  │◀────▶│ settle/route │       │ Next.js 16   │
     └──────────────┘      └────────┬────────┘      │ payout       │       └──────┬───────┘
                                    │               └──────┬───────┘              │
                                    ▼                      │                      │
                             ┌─────────────┐               │                      │
                             │ packages/db │  SQLite / Cloudflare D1               │
                             └──────┬──────┘               │                      │
                                    │                      │                      │
                                    ▼                      ▼                      ▼
                             ┌──────────────────────────────────────────────────────────┐
                             │ workers/bats  (Cloudflare Worker + crons + Telegram)     │
                             └──────────────────────────────────────────────────────────┘

   Off to the side, reading market data and acting through the same program:

     packages/gecko (CoinGecko) ──▶ apps/guard (policy: borrow/repay/extend/redeem) ──▶ devnet txs
                                              └──▶ apps/mcp (tools for Claude, Cursor)
                                              └──▶ packages/agent (library)
```

---

## 1. Floor program — `programs/floor`

Rust, built with [Pinocchio](https://github.com/anza-xyz/pinocchio) (no `solana-program`, no heap allocator). One file,
[`src/lib.rs`](programs/floor/src/lib.rs), with the invariants documented in the header comment.

**Program ID (devnet and mainnet):** `DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2`

### Instructions

| Tag | Instruction | Who can call it | What it does |
| --- | --- | --- | --- |
| 0 | `init_config` | program upgrade authority | Creates the global config: treasury, backing cap, launch authority |
| 1 | `init_vault` | anyone | Creates a token's vault after checking the mint's authorities are revoked |
| 2 | `deposit` | anyone | Adds SOL to the vault (attach or top up a floor) |
| 3 | `redeem` | token holder | Burns tokens for their share of the SOL, minus 2% |
| 4 | `borrow` | token holder | Locks tokens, pays out up to 90% of floor value, 2% fee |
| 5 | `repay` | borrower | Principal + fee back in, collateral unlocked |
| 6 | `extend` | borrower | Moves the expiry out, 2% fee |
| 7 | `settle` | anyone, after expiry | Burns the collateral, writes off the debt |
| 8 | `set_creator` | admin | Records the token's creator |
| 9 | `set_config` | admin | Treasury, backing cap, pause flag, launch authority (via Squads) |
| 10 | `set_admin` | admin | Hands admin to a new key (the multisig) |
| 11–13 | `pool_init` / `pool_deposit` / `pool_withdraw` | lender | The token's lending pool: SOL in, shares out, and back |
| 14–17 | `pool_borrow` / `pool_repay` / `pool_settle` / `pool_extend` | borrower | Loans funded by lenders instead of the vault |

### Safety properties

- **The floor never falls.** Deposits raise it, redemptions pay below it, borrowed debt counts as backing, repayments are
  floor-neutral, and settlement burns collateral worth at least the debt.
- **Exit is always open.** `redeem`, `repay` and `settle` ignore the pause flag — only new deposits, borrows and
  attachments can be paused.
- **Mint checks happen once**, at vault creation: mint and freeze authority must be revoked, and Token-2022 mints may
  only use the metadata extensions (no transfer fees, no transfer hooks, no permanent delegate).
- **A per-vault backing cap** (currently 25 SOL) limits how much a single vault can hold while the program is unaudited.

### Accounts

| PDA seed | Account | Size |
| --- | --- | --- |
| `[config]` | Global config | 112 bytes |
| `[vault, mint]` | A token's floor vault | 120 bytes |
| `[loan, vault, borrower]` | One open loan per borrower per vault | 96 bytes |
| `[pool, mint]` / `[lend, pool, owner]` | Lending pool and a lender's position | 96 / 80 bytes |

---

## 2. SDK — `packages/sdk`

Everything the program speaks, in TypeScript (`@bats/sdk`):

- **PDAs** — `configPda`, `vaultPda`, `loanPda`, `ata`, plus the pool seeds in [`pool.ts`](packages/sdk/src/pool.ts).
- **Decoders** — `decodeConfig`, `decodeVault`, `decodeLoan`, `decodeMint`, `decodePool`, `decodePosition`.
- **Quote math** — `floorOf`, `redeemQuote`, `borrowQuote`, `maxNewPrincipal`, `extendFee`, `poolSharesFor`. These are
  the same formulas the program uses, so a quote can be shown before a transaction is signed.
- **Instruction builders** — one per program instruction: `initConfigIx`, `depositIx`, `redeemIx`, `borrowIx`, `repayIx`,
  `extendIx`, `settleIx`, `setCreatorIx`, `setConfigIx`, `setAdminIx`, and the whole `pool*` family.
- **Helpers** — `loadVault`, `loadLoan`, `loadPool`, `floorPerToken`, and multi-instruction builders (`borrowIxs`,
  `poolBorrowIxs`, …) that create ATAs and escrow accounts when they are missing.

Constants live at the top of [`index.ts`](packages/sdk/src/index.ts): fee rates, max LTV, debt cap, term limits, account
sizes. **Change a fee there and in `programs/floor/src/lib.rs` together** — the SDK is the mirror, not the source.

---

## 3. Launchpad — `packages/launch`

Launches a new token **with** a floor already attached, in one transaction.

- Built on **Meteora DBC 1.5.13** (a pump.fun-style bonding curve): 28 → 410 SOL market cap, graduating after about
  85 SOL raised, 1% trading fee.
- One transaction creates the curve pool, the BATS vault (with the creator recorded), and the escrow — the devnet
  example was 891 bytes.
- The **floor share** (`floor_bps`, minimum 2000 = 20%) is the slice of trading fees the keeper sends to the floor
  instead of the creator. `BTWO` launched with a 50% floor share.
- After graduation the curve migrates to a Meteora DAMM v2 pool; the keeper then routes LP fees the same way.

Config: [`scripts/devnet-launchpad.json`](scripts/devnet-launchpad.json) · code: [`packages/launch`](packages/launch) ·
CLI: [`scripts/launchpad.ts`](scripts/launchpad.ts) (devnet config `D8XUuP48zGhPV4V2weQANziAAXiGYy7cwXahfUpWXYMs`).

---

## 4. Web app — `apps/web`

[Next.js 16](https://nextjs.org) (App Router) on Cloudflare via OpenNext.

### Pages

| Route | What it does |
| --- | --- |
| `/` | Landing page |
| `/borrow` | The token list: every vault, its floor, and the borrow/repay/extend/redeem actions (old `/app` links redirect here) |
| `/t/[mint]` | One token's page: attach, back, redeem, borrow, repay, extend |
| `/lend` | Deposit into a token's lending pool and withdraw |
| `/launch` | Launch a token with a floor — builds the transaction, the creator signs last |
| `/creator` | Creator earnings, payout history, public/private payout toggle |
| `/points` | The devnet points campaign leaderboard |
| `/docs` | "How BATS works" — plain-English explanation |
| `/app` | Redirect → `/borrow` |

### API routes

| Route | What it does |
| --- | --- |
| `POST /api/launch` | Builds the one-transaction launch, signed by the mint + launch authority; the creator signs last |
| `GET /api/metadata/[mint]` | On-chain token metadata URI (`https://usebats.xyz/api/metadata/<mint>` — written on-chain at launch, so the domain must be live **before** the first mainnet launch) |
| `POST /api/trade` | Buy/sell quotes and transactions: Meteora curve while the token is on the bonding curve, DAMM v2 after graduation, Jupiter for tokens not launched on BATS. The server never holds user keys |
| `GET /api/image` , `/api/image/[id]` | Generated token/OG images |
| `* /v1/spr/[...path]` | Same-path proxy for Helius Solana Privacy Rings so the browser SDK never sees the Helius API key (see [Privacy](#privacy)) |

The web app reads vault state from the indexer API and builds transactions with `@bats/sdk`.

---

## 5. Indexer — `apps/indexer`

A cursor-based catch-up indexer for the floor program: it walks the program's transactions, writes events, vaults, loans
and floor history into the database, and serves them back. A Helius webhook is only a **nudge** — without it the indexer
polls every 60 seconds, so it can never fall behind permanently.

Read API (see [`api.ts`](apps/indexer/src/api.ts) for the full list):

| Endpoint | Returns |
| --- | --- |
| `GET /health` | Cursor and row counts |
| `GET /vaults` · `GET /vaults/:mint` | Every vault / one vault with pool, floor history, open loans and recent events |
| `GET /pools` | Every lending pool |
| `GET /events?mint=` | Recent program events |
| `GET /ledger` | Every keeper action, for the public ledger page |
| `GET /creators/:wallet` | What a creator is owed, their vaults, payout preference |
| `POST /creators/:wallet/payout` | Turn private payouts on/off (signed by the wallet) |
| `POST /webhooks/helius` | Webhook receiver, authenticated with `HELIUS_WEBHOOK_SECRET` (401 otherwise) |
| `GET/POST /points/*` | Points campaign: join, leaderboard, per-wallet score |

Run it standalone on devnet: `wsl -d Ubuntu -- bash apps/indexer/devnet.sh` (port 8788).

---

## 6. Keeper — `apps/keeper`

One runner, three jobs ([`jobs.ts`](apps/keeper/src/jobs.ts)), all logged to the ledger:

| Job | Schedule (in production) | What it does |
| --- | --- | --- |
| `settle` | every 10 min | Settles expired loans: burns the collateral, writes off the debt, floor goes up |
| `route` | every 15 min | Claims bonding-curve fees and post-graduation DAMM v2 LP fees, splits them by the vault's floor share, sends the creator their part |
| `payout` | hourly | Pays creators what they are owed, with a minimum and a reserve left behind |

[`private-payouts.ts`](apps/keeper/src/private-payouts.ts) pays creators through a Helius privacy ring when they have
opted in. Cron dispatch is done by minute inside a single `* * * * *` trigger, because a Cloudflare account only allows
so many cron triggers (see the header of [`workers/bats/src/index.ts`](workers/bats/src/index.ts)).

Run once on devnet: `wsl -d Ubuntu -- bash apps/keeper/devnet.sh --once [settle|route|payout]`.

---

## 7. Database — `packages/db`

One schema, two runtimes: plain SQLite (`node:sqlite`) when you run the indexer and keeper locally, Cloudflare D1 in
production. Migrations live in [`workers/bats/migrations`](workers/bats/migrations).

Tables: `events`, `vaults`, `loans`, `floor_history`, `ledger`, `pools`, `points` + creator preferences.

> Keep the SQLite file inside WSL (`~/bats/…`). SQLite locking is unreliable on OneDrive and across Windows/WSL.

---

## 8. Floor Guard, the AI agent — `apps/guard`

An agent that **doesn't panic-sell**. It watches the market on CoinGecko and, when a token dumps, borrows against its
BATS floor instead of selling at the bottom. It repays when the price recovers, handles loan expiry (repay or extend,
whichever the numbers favor), and redeems when the market trades below the floor. Every decision is logged with the
CoinGecko numbers it used.

It ships three ways:

| | What | Where |
| --- | --- | --- |
| Autonomous agent | `watch` loop: CoinGecko → policy → transaction (or paper trade) → decision log + HTML report | `apps/guard` |
| MCP tools | The same decisions available to Claude, Cursor or any MCP client | `apps/mcp` |
| Scout | Trending long-tail Solana tokens that can get a floor today, with mainnet mint checks and cost estimates | `apps/guard scout` |

```bash
cd apps/guard
pnpm scout                 # which trending tokens can get a floor, and what it costs
pnpm watch --once          # one paper pass: prints decisions, writes data/report.html
pnpm watch                 # keep watching (every 300 s)
```

Paper mode is the default and needs only a CoinGecko key — no wallet, no SOL. Full policy, configuration, screenshots and
safety notes: **[apps/guard/README.md](apps/guard/README.md)**. Submission notes:
[apps/guard/SUBMISSION.md](apps/guard/SUBMISSION.md).

Supporting packages: `packages/gecko` (the CoinGecko client and candle math) and `packages/agent`
(`BatsAgent`: balances, quotes, borrow, repay, extend, redeem as a library).

---

## 9. MCP server — `apps/mcp`

Lets an AI agent operate on BATS **with its own wallet** — any MCP client works (Claude Code, Claude Desktop, Cursor).

| Tool | What it does |
| --- | --- |
| `bats_wallet` / `bats_tokens` / `bats_token` | Agent's address and limits; tokens with a floor |
| `bats_quote` | What a loan pays and costs, and whether it can be funded |
| `bats_borrow` / `bats_repay` / `bats_extend` / `bats_loans` | The loan lifecycle (borrow can pay into a private balance) |
| `bats_lend` / `bats_withdraw` / `bats_position` | Lending pools |
| `bats_redeem` | Burn tokens for SOL at the floor |
| `bats_market` / `bats_advise` / `bats_scout` | CoinGecko market snapshot, Floor Guard advice, trending-token scout |

```bash
claude mcp add bats -e BATS_KEYPAIR=$HOME/agent-wallet.json -e COINGECKO_API_KEY=... \
  -- node --no-warnings apps/mcp/src/server.ts
```

Details and the full environment table: **[apps/mcp/README.md](apps/mcp/README.md)**.

---

## 10. Telegram bot — `apps/bots`

`@BATSpad_bot` on devnet, served by the worker's `/telegram/webhook`.

| Command | What it does |
| --- | --- |
| `/start`, `/help` | Help |
| `/floor <mint>` | A token's floor, backing and lending capacity |
| `/back` | Top up a floor |
| `/borrow` | Borrow against your tokens |
| `/launch` | Link to the launch page |
| `/claim` | Link to creator payouts |
| `/points` | Your points-campaign score (devnet) |
| `/start link_…` | Wallet linking for the points campaign |

The bot only sends links and reads data — it never signs anything. Webhook auth uses `TELEGRAM_WEBHOOK_SECRET`
(`x-telegram-bot-api-secret-token`), rejected with 401 otherwise.

---

## 11. Cloudflare Workers — `workers`

| Worker | Purpose | Deploys from |
| --- | --- | --- |
| `workers/bats` (`bats-v3`) | Indexer HTTP API + Helius webhook + keeper crons + Telegram bot. D1 database `bats-v3`. | `.github/workflows/deploy-worker.yml` on push |
| `workers/home` (`bats-home`) | Holds the domain with a redirect to devnet until mainnet | deleted by the mainnet workflow |

The web app deploys separately as `bats-v3-web` (OpenNext) from `.github/workflows/deploy-web.yml`.

---

## 12. CLI and scripts — `scripts`

| Script | What it does |
| --- | --- |
| `scripts/bats.ts` | The full CLI: every floor instruction, plus `test-mint` and `show <mint>` |
| `scripts/launchpad.ts` | Launchpad: create the DBC config, launch a token, buy/sell |
| `scripts/cluster.ts` | Cluster helper — **every script refuses mainnet unless you pass `--mainnet`** (it checks the RPC's genesis hash) |
| `scripts/devnet.sh` | Runs a command on devnet with `~/.config/solana/id.json` |
| `scripts/mainnet-keys.sh` | Prints the mainnet public keys; never overwrites existing key files |
| `scripts/private-devnet.ts` | Demo: borrow straight into a Helius privacy ring, in one transaction |
| `scripts/private-payout-devnet.ts` | Demo: ring withdrawal straight into a vault PDA |
| `scripts/send-api-launch.ts` | Calls `POST /api/launch` like the website does |
| `scripts/probe-usdc-size.ts` | Measures an account size (USDC) for rent/size checks |

---

## Privacy

BATS integrates **Helius Solana Privacy Rings** (`@heliuslabs/spr`) at three points:

1. **Private loans** — `bats_borrow` (and `scripts/private-devnet.ts`) can pay the loan straight into a private ring
   balance instead of the public wallet. Verified on devnet: tx `5EQD…ChrY` (borrow + ring deposit in one transaction).
2. **Private backing** — SOL can be moved from a private balance into a vault PDA, so a floor can be topped up without
   revealing the source. Verified on devnet: tx `5QuM…8VjB` (0.01 SOL into the `BTWO` vault).
3. **Private creator payouts** — a creator opts in (`POST /creators/:wallet/payout { private: true }`), and the keeper
   pays them through a ring ([`apps/keeper/src/private-payouts.ts`](apps/keeper/src/private-payouts.ts), cron
   `.github/workflows/private-payouts.yml`).

Because the browser must talk to Helius on the exact same path (the prover signs the request path), the site proxies it
through `apps/web/src/app/v1/spr/[...path]/route.ts`: the browser talks to us, we add the Helius key server-side, and
the key never reaches a visitor. Traffic is end-to-end encrypted to Helius' attested enclave, so the proxy only relays
bytes.

**What privacy does and does not hide:** the ring deposit and everything after it are hidden; the loan itself is still
on-chain. Requires `HELIUS_API_KEY` / `HELIUS_PRIVACY_ENDPOINT`.

---

## Quick start

Needs **Node 24+** and **pnpm**. The program and its tests run in **WSL** (LiteSVM ships no Windows binary).

```bash
pnpm install

pnpm build:program            # cargo build-sbf in WSL, copies the .so into programs/floor/target/deploy
pnpm test:program             # Rust invariant tests (200 × 500 random operations)
pnpm --filter @bats/sdk test  # 21 LiteSVM tests (runs in WSL)

cd apps/web && cp .env.example .env.local && pnpm dev   # http://localhost:3000
```

Run the indexer and keeper on devnet (DB inside WSL):

```bash
wsl -d Ubuntu -- bash apps/indexer/devnet.sh    # :8788
wsl -d Ubuntu -- bash apps/keeper/devnet.sh     # or --once [settle|route|payout]
```

Program keypair: `~/bats-keys/bats_floor-keypair.json` inside WSL — deliberately outside OneDrive and outside the repo.
The pre-commit key guard runs from `.githooks/` (`git config core.hooksPath .githooks`).

---

## Commands

```bash
pnpm build:program                              # cargo build-sbf in WSL, copies .so to programs/floor/target/deploy
pnpm test:program                               # Rust invariant test (200 × 500 random ops)
pnpm --filter @bats/sdk test                    # 21 LiteSVM tests covering the guide's checklist (runs in WSL)
pnpm test                                       # every workspace package that has a test script
wsl -d Ubuntu -- bash scripts/devnet.sh show <mint>       # CLI on devnet with ~/.config/solana/id.json
wsl -d Ubuntu -- bash apps/keeper/devnet.sh --once        # settle keeper on devnet
cd apps/web && pnpm dev                         # web app (copy .env.example to .env.local)
```

CLI examples:

```bash
wsl -d Ubuntu -- bash scripts/devnet.sh attach <mint>          # give a token a floor
wsl -d Ubuntu -- bash scripts/devnet.sh show <mint>            # floor, backing, loans, pool
SOLANA_KEYPAIR=~/bats-keys/launch-authority.json node scripts/launchpad.ts launch …
```

---

## Tests

| What | Command |
| --- | --- |
| Program invariants (randomized) | `pnpm test:program` |
| SDK + program, LiteSVM (21 tests, the guide's checklist) | `pnpm --filter @bats/sdk test` |
| Floor Guard policy (pure) + live tests | `cd apps/guard && pnpm test` (live ones skip without a CoinGecko key) |
| CoinGecko client | `pnpm --filter @bats/gecko test` |
| Telegram bot | `cd apps/bots && pnpm test` |
| MCP server end-to-end | `node apps/mcp/smoke.mjs` |
| Everything | `pnpm test` |

---

## Environment variables

Each app has its own example file where it needs one (`apps/web/.env.example`, `apps/guard/.env.example`). A root
`.env` (gitignored) is shared by the scripts and the agent tooling:

| Variable | Used by | Notes |
| --- | --- | --- |
| `BATS_RPC_URL` | guard, mcp, scripts | RPC endpoint; a Helius URL is more reliable than the public one |
| `MAINNET_RPC_URL` | guard scout | Mainnet RPC for mint checks |
| `HELIUS_API_KEY` | guard, mcp | Enables privacy rings and Helius data |
| `HELIUS_PRIVACY_ENDPOINT` | web, keeper | Privacy-ring endpoint |
| `HELIUS_WEBHOOK_SECRET` | indexer | Auth for the Helius webhook (16+ chars) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` | bots, worker | Bot token and webhook auth |
| `COINGECKO_API_KEY` / `COINGECKO_PLAN` | guard, mcp | `plan` is `pro` (default) or `demo` for free keys |
| `CLOUDFLARE_API_TOKEN` | deploys | GitHub Actions secret, never in the repo |
| `BATS_KEYPAIR`, `BATS_CLUSTER`, `BATS_MAX_LOAN_SOL`, `BATS_MAX_LEND_SOL` | guard, mcp | The agent's own wallet and its spending limits |

Production secrets are **not** in `.env` — they live only in Cloudflare (`wrangler secret put`): `RPC_URL`,
`KEEPER_KEY`, `LAUNCH_AUTHORITY_KEY`, plus the webhook and Telegram secrets listed under
[Hosting and deploys](#hosting-and-deploys).

Never commit keys: `.env*` is gitignored and the pre-commit hook blocks Solana secret files.

---

## Hosting and deploys

| What | Where | Deploys |
| --- | --- | --- |
| Web app | https://bats-v3-web.fulcrum-waitlist.workers.dev (Worker `bats-v3-web`, OpenNext) | `.github/workflows/deploy-web.yml` on push |
| Indexer API + Helius webhook + keeper crons + Telegram bot | https://bats-v3.fulcrum-waitlist.workers.dev (Worker `bats-v3`, D1 `bats-v3`) | `.github/workflows/deploy-worker.yml` on push |
| Private payouts | cron workflow | `.github/workflows/private-payouts.yml` |
| Mainnet | manual | `.github/workflows/deploy-mainnet.yml` — type `mainnet` to confirm |
| Telegram | `@BATSpad_bot` → `/telegram/webhook` on `bats-v3` | webhook set once with `setWebhook` |

Secrets live only in Cloudflare (`wrangler secret put`) and in the GitHub secret `CLOUDFLARE_API_TOKEN`:

- `bats-v3`: `RPC_URL`, `KEEPER_KEY`, `HELIUS_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`
- `bats-v3-web`: `RPC_URL`, `LAUNCH_AUTHORITY_KEY`

To get webhooks, point a Helius webhook (account address = the program ID, raw or enhanced type) at
`https://<indexer-host>/webhooks/helius` with the auth header set to `HELIUS_WEBHOOK_SECRET`.

Domains: devnet lives on `devnet.usebats.xyz` / `devnet-api.usebats.xyz`. `usebats.xyz` must be attached to the mainnet
site **before the first mainnet launch**, because every token's metadata URI is written on-chain and can never change
(runbook step 7 in [`MAINNET.md`](MAINNET.md)).

---

## Verified on devnet

**Floor program `DX4B…qe2`:**

- **Script launch:** `BTWO` (50% floor share) went out in one 1,018-byte transaction: pool, vault with creator recorded,
  and escrow.
- **Buy and fees:** a 0.3 SOL curve buy produced 0.0024 SOL in fees. The keeper claimed them and deposited 0.0012 SOL
  into the vault in the same transaction.
- **Web launch:** `POST /api/launch` built a transaction signed by the mint and the launch authority; the creator
  wallet signed it last and it landed.
- **Borrow and repay** against a launched token were verified on the previous program build (the loan code didn't change).
- **Private loan + ring deposit** in one tx: `5EQD…ChrY`. **Private backing** into a vault: `5QuM…8VjB`.

**Indexer + keeper:**

- **Indexer:** backfilled the whole program (5 txs, 4 events, 2 vaults). A wrong webhook secret gets 401. A live `back`
  was indexed as soon as the webhook nudge arrived, with a new floor snapshot.
- **Keeper, curve fees:** routed 0.0016 SOL of fees (floor +0.0008), then paid the creator their 0.0008, leaving 0 owed.
- **Keeper, after graduation:** a test curve (`D9A9…iBXC`, graduates at ~0.22 SOL) was completed with a partial-fill buy
  and migrated to DAMM v2. After a DAMM v2 buy and sell, the keeper claimed 0.00056 SOL of LP fees from its locked
  position and deposited half into the floor.

The full checklist (every instruction, LiteSVM and devnet) is in [`MAINNET.md`](MAINNET.md).

---

## Before mainnet

1. Get the `.so` reviewed or audited. It is unaudited; the cap limits losses.
2. Deploy with a fresh program keypair, run `init-config <squads-treasury> 25 <launch-authority>`, then `set-admin
   <squads>` and `solana program set-upgrade-authority … --new-upgrade-authority <squads>`.
3. Set `NEXT_PUBLIC_RPC_URL` to a Helius mainnet URL and `NEXT_PUBLIC_CHAIN=solana:mainnet`.

The complete runbook — keys, Squads handover, domain order, launch day — is **[`MAINNET.md`](MAINNET.md)**.

---

## Known risks

- **The program is unaudited.** The per-vault backing cap (25 SOL) limits losses if a bug exists.
- Floors on 1B-supply tokens start very small. Market the floor-to-price ratio and how it grows.
- Launchpad fee routing trusts the keeper, a hot key. The public ledger and automatic payouts are the check on that.
  (Meteora requires the fee claimer to sign each claim, so it cannot be a Squads spending limit as written.)
- If the launch-authority key leaks, an attacker can claim the creator role on tokens that have no vault yet. Rotate it
  with `set_config` through Squads.
- Privacy hides what happens after the ring deposit, not the loan itself.
- Don't point the guard agent at a wallet holding more than you can lose.

---

## Attribution

Market data: [Data by CoinGecko API](https://www.coingecko.com/en/api?utm_source=bats&utm_medium=referral) ·
On-chain data provided by GeckoTerminal.
