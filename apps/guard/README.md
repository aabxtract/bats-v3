# BATS Floor Guard: an agent that doesn't panic-sell

**Long Tail hackathon (CoinGecko API × Superteam), AI Agents track.**

When a long-tail token dumps, holders who need SOL sell at the bottom. Floor Guard watches the market on CoinGecko and,
instead of selling, **borrows SOL against the token's BATS floor**: up to 90% of floor value, no liquidation, no
interest. It **repays when CoinGecko shows the price has recovered**, handles loan expiry (repay or extend, whichever
the numbers favor), and **redeems at the floor when the market trades below it**. Every decision is logged with the
CoinGecko numbers it used, so each action can be checked.

It ships three ways:

| | What | Where |
| --- | --- | --- |
| Autonomous agent | `watch` loop: CoinGecko → policy → Solana transaction (or paper trade) → decision log + HTML report | `apps/guard` |
| MCP tools | `bats_market`, `bats_advise`, `bats_scout`, `bats_redeem` added to the BATS MCP server, so Claude, Cursor or any MCP client can do the same | `apps/mcp` |
| Scout | Trending long-tail Solana tokens on CoinGecko that can get a BATS floor today, with mainnet mint checks and what a floor would cost | `apps/guard scout` |

> Demo video: _add link_ · [Screenshots](#screenshots) · Submission notes: [SUBMISSION.md](SUBMISSION.md)

## Run it (about 2 minutes)

Needs Node 24+ and pnpm. Paper mode needs only a CoinGecko API key: no wallet, no SOL.

```bash
pnpm install
cp apps/guard/.env.example .env      # or add the keys to your existing root .env
# set COINGECKO_API_KEY (and COINGECKO_PLAN=demo if it's a free Demo key)

cd apps/guard
pnpm scout                    # which trending long-tail tokens can get a floor, and what it costs
pnpm watch --once             # one paper pass over guard.config.json, prints decisions, writes data/report.html
pnpm watch                    # keep watching (every 300 s)
pnpm guard market <mint>      # the CoinGecko snapshot the policy reads, for any Solana token
pnpm test                     # policy tests
```

**Live mode** signs real transactions on devnet with the agent's own wallet (fund it with only what it may use):

```bash
BATS_KEYPAIR=~/agent-wallet.json pnpm watch --live --once
```

### MCP (Claude Code example)

```bash
claude mcp add bats -e BATS_KEYPAIR=$HOME/agent-wallet.json -e COINGECKO_API_KEY=... -e BATS_MAX_LOAN_SOL=0.5 \
  -- node --no-warnings /path/to/bats/apps/mcp/src/server.ts
```

Then ask: *"Scout trending Solana tokens that could get a BATS floor"* or *"Should I borrow against my GRAD? Use POPCAT
as the market."* The agent calls `bats_advise`, gets an action plus its evidence, and acts with `bats_borrow` /
`bats_repay` / `bats_extend` / `bats_redeem` within the wallet's limits.

## How it works

```
             CoinGecko API                                   Solana
  ┌──────────────────────────────────┐          ┌──────────────────────────────┐
  │ token: price, liquidity, volume  │          │ BATS vault + pool accounts:  │
  │ top pool → hourly OHLCV          │          │ floor, backing, lend capacity│
  │ SOL/USD                          │          │ wallet: SOL, tokens, loans   │
  └────────────────┬─────────────────┘          └──────────────┬───────────────┘
                   │  market snapshot (src/market.ts)          │  (packages/agent)
                   └──────────────────┬────────────────────────┘
                                      ▼
                     policy (src/policy.ts, pure, unit-tested)
               hold · borrow · repay · extend · redeem · let_expire
                     + reasons + every number it used
                                      ▼
             paper: simulate with real on-chain quotes  │  live: sign + send from the agent wallet
                                      ▼
              data/guard-log.jsonl  →  data/report.html  (CoinGecko attribution on every view)
```

| File | Role |
| --- | --- |
| `packages/gecko/src/index.ts` | CoinGecko client and candle math (moves, volatility, drawdown) |
| `apps/guard/src/market.ts` | One market snapshot per token from three CoinGecko calls |
| `apps/guard/src/policy.ts` | The decision rules |
| `apps/guard/src/guard.ts` | The loop: read vault + market + wallet, decide, act, log |
| `apps/guard/src/scout.ts` | Trending tokens × mainnet mint rules × floor cost |
| `apps/guard/src/report.ts` | Static HTML report from the log |
| `apps/guard/src/cli.ts` | `scout`, `market`, `watch`, `report` |
| `apps/mcp/src/server.ts` | The same as MCP tools |

## Configuration

`guard.config.json`:

| Field | Meaning |
| --- | --- |
| `positions[].mint` | Token with a BATS floor on the cluster the guard runs on |
| `positions[].market` | Mainnet token whose CoinGecko market drives decisions. Omit on mainnet; on devnet use a real token or `"trending-dump"` |
| `positions[].paperHoldings` | Paper mode: tokens the simulated wallet starts with |
| `paperSol` | Paper mode: starting SOL |
| `intervalSec` | Seconds between passes in `watch` |
| `policy.*` | Overrides for the rules below |

| Policy field | Default | |
| --- | --- | --- |
| `dumpPct24h` / `dumpPct1h` | 25 / 12 | Borrow when the 24h or 1h move is this bad (%) |
| `recoverPct` | 20 | Repay when the price is this far above the borrow price (%) |
| `borrowFraction` | 0.5 | Share of holdings locked per loan |
| `maxLoanSol` | 0.5 | Per-loan ceiling (also `BATS_MAX_LOAN_SOL`) |
| `minLoanSol` | 0.0005 | Skip loans smaller than this |
| `minLiquidityUsd` | 10000 | Ignore thinner markets |
| `maxDataAgeSec` | 600 | Ignore older data |
| `expiryWindowHours` | 24 | Handle loans this close to expiry |
| `termDays` | 7 | Loan length |
| `redeemFraction` | 0.25 | Share of holdings redeemed when the market is under the floor |
| `feeBufferSol` | 0.01 | SOL kept back for fees when repaying |

Environment: see [`.env.example`](.env.example). Demo keys allow about 30 calls a minute; one guard pass uses about 3 calls per position, and a scout about 2.

## Tests

```bash
pnpm test                         # in apps/guard: policy unit tests + live tests (live ones skip without COINGECKO_API_KEY)
pnpm --filter @bats/gecko test    # client: parsing, key headers, plan switching, retries
node apps/mcp/smoke.mjs           # MCP: all tools over stdio (needs BATS_KEYPAIR; market tools need COINGECKO_API_KEY)
```

The live tests hit the real CoinGecko API, Solana mainnet (scout mint checks) and the BATS devnet program.

## How the CoinGecko API is used

CoinGecko is the agent's only market input. Without it the guard holds and does nothing.

| Endpoint | Used for |
| --- | --- |
| `/onchain/networks/solana/tokens/{address}?include=top_pools` | Price, liquidity (reserve), 24h volume, FDV, and the token's top pool |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | 25 hourly candles: 1h and 24h moves (the dump trigger), realized hourly volatility, 24h drawdown |
| `/simple/price?ids=solana` | SOL/USD, to compare market price with the floor (which is in SOL) |
| `/onchain/networks/solana/trending_pools` | Scout candidates; `trending-dump` market for paper runs |
| `/onchain/networks/solana/new_pools` | `scout --new` |
| `/onchain/simple/networks/solana/token_price/{addresses}` | Batch prices (client method, up to 30 tokens per call) |
| `/onchain/networks/solana/tokens/{address}/info` | GT score, holders (client method) |

How the data drives decisions (`src/policy.ts`, pure and unit-tested):

- **Data guard:** no action on stale data (older than 10 minutes) or thin markets (liquidity under the configured minimum).
- **Borrow instead of selling:** 24h move ≤ -25% or 1h move ≤ -12% → lock part of the holdings and borrow, capped by the
  agent's per-loan limit and the vault's lending capacity. The log shows SOL received now vs SOL from selling at the CoinGecko price.
- **Repay on recovery:** CoinGecko price ≥ 20% above the price when the guard borrowed → repay and take the collateral back.
- **Redeem under the floor:** CoinGecko price (in SOL) below the floor's redeem value → redeem part of the holdings, because the floor pays more than the market.
- **Expiry:** within 24h of expiry, repay if the wallet can; otherwise extend only if keeping the collateral is worth more than the 2% fee.

Client: `packages/gecko` (plain `fetch`, Pro or Demo key, retries on rate limits, switches root URL if the key is the other kind).

**Attribution:** every CLI output, MCP result and the HTML report carries "Data by CoinGecko API · On-chain data provided by GeckoTerminal",
linked to coingecko.com/en/api.

## How Solana is used

- **The BATS floor program** (Pinocchio, devnet `DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2`): every floor, loan quote and
  lending capacity the guard uses is read from on-chain vault, pool and mint accounts. Live mode sends real `borrow`, `repay`,
  `extend` and `redeem` transactions from the agent's wallet and logs Solscan links.
- **Mainnet mint checks (scout):** each trending token's mint account is read from Solana mainnet to apply the BATS attach
  rules: mint authority revoked, freeze authority revoked, and Token-2022 limited to the metadata extensions.
- **Agent wallet:** live mode uses its own keypair, with per-loan and per-deposit ceilings (`BATS_MAX_LOAN_SOL`).

### Mainnet vs devnet, plainly

The BATS program is live on **devnet**; mainnet launch is pending. Devnet tokens have no market, so on devnet each watched
position names a **real mainnet token as its market reference** (`"market"` in `guard.config.json`, or `"trending-dump"`
to follow the trending Solana token with the worst 24h move). In that mode the guard uses only relative signals (moves,
volatility, liquidity) and never compares the reference price with the devnet floor. It's labeled in every log line and in
the report. On mainnet, the market is the token itself and the price-vs-floor rules switch on.

## What was built for the hackathon (from 1 Dec 2026)

BATS itself (floor program, SDK, web app, keeper, indexer and the original MCP server) existed before 1 Dec. New for Long Tail:

- `packages/gecko`: the CoinGecko client (token, pools, OHLCV, trending, new pools, batch prices, token info, candle math).
- `apps/guard`: the Floor Guard agent: policy, market snapshot, paper and live execution, decision log, HTML report, scout, CLI, tests.
- `apps/mcp`: new tools `bats_market`, `bats_advise`, `bats_scout`, `bats_redeem`.
- `packages/agent`: `balance`, `solBalance` and `redeem`, so an agent can see its holdings and redeem at the floor.

## Screenshots

All from real runs (CoinGecko API, Solana mainnet mint checks, BATS devnet vaults), 13-14 Dec 2026.

**The guard borrows instead of selling into a dump.** BEAT fell 67.9% in 24h on CoinGecko; the guard borrowed against
GRAD's floor from its devnet lending pool. Next morning it keeps holding the loan: price is -10.7% since the borrow, and
it repays at +20%.

![pnpm watch: borrow on a CoinGecko-detected dump, then hold the open loan](docs/watch.png)

**The decision report** (`data/report.html`): latest call per token, and every decision with the CoinGecko numbers behind it.

![Floor Guard report](docs/report.png)

**Scout:** trending long-tail Solana tokens on CoinGecko, mints checked on mainnet, and what a floor would cost.

![pnpm scout: trending tokens that can get a BATS floor](docs/scout.png)

## Safety

- Paper mode is the default; `--live` is explicit and needs a keypair.
- Per-loan ceiling, minimum loan size, and the vault's 50% debt cap all apply. Loans never liquidate: the worst case is
  losing the collateral at expiry while keeping the SOL already received.
- The BATS program is unaudited. Don't point the agent at a wallet holding more than you can lose.
- Never commit API keys: `.env*` is gitignored and the pre-commit hook blocks Solana secret keys.
