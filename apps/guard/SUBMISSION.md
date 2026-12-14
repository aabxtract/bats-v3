# Submission notes: Long Tail hackathon, AI Agents track

Field answers for the Superteam Earn form, and the demo video plan. Fill in the blanks marked **TODO**.

## Form answers

**Project name:** BATS Floor Guard

**One-line pitch:** An AI agent that doesn't panic-sell: when CoinGecko shows a Solana token dumping, it borrows SOL
against the token's BATS floor (no liquidation, no interest) instead of selling, and repays when the price recovers.

**Track:** AI Agents with Coingecko Data

**Link (live app / demo):** https://github.com/aabxtract/bats-v3/tree/master/apps/guard (no hosted UI; the agent runs from the README)

**GitHub repo:** https://github.com/aabxtract/bats-v3 (must be public)

**Demo video:** **TODO** (YouTube, Loom or X; 3 minutes or less; viewable by anyone with the link)

**Team X handles:** **TODO**

**Role of the CoinGecko API:**
CoinGecko is the agent's only market input. For every token it watches, it reads price, liquidity and 24h volume
(`/onchain/networks/solana/tokens/{address}`), the top pool's hourly OHLCV (1h and 24h moves, realized volatility,
drawdown) and SOL/USD. Those numbers decide every action: borrow on a dump, repay on recovery, redeem when the market is
below the floor, and never act on stale or thin data. The scout uses CoinGecko's trending and new Solana pools to find
long-tail tokens that could get a BATS floor. Every decision is logged with the CoinGecko numbers behind it, and all
output carries "Data by CoinGecko API · On-chain data provided by GeckoTerminal".

**How it uses Solana:**
BATS is a Solana program (Pinocchio, devnet `DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2`) that gives any token a SOL
floor and lends against it. The agent reads floors, loan quotes and lending capacity from on-chain vault, pool and mint
accounts, and in live mode signs `borrow`, `repay`, `extend` and `redeem` transactions from its own wallet with per-loan
limits. The scout reads each trending token's mint on Solana mainnet to check the BATS attach rules (mint and freeze
authority revoked, allowed Token-2022 extensions). The same actions are exposed as MCP tools for Claude, Cursor and other
agents.

**Existing project: what was built from 1 Dec:**
BATS (program, SDK, web app, keeper, indexer, original MCP server) existed before 1 Dec. New for this hackathon:
`packages/gecko` (CoinGecko client), `apps/guard` (the Floor Guard agent: policy, market snapshots, paper and live
execution, decision log, HTML report, scout, CLI, tests), four MCP tools (`bats_market`, `bats_advise`, `bats_scout`,
`bats_redeem`) and `balance` / `solBalance` / `redeem` in `packages/agent`. Details: `apps/guard/README.md`.

## Checklist (from the track listing)

- [x] CoinGecko API data is core (the agent can't act without it)
- [x] Uses Solana (on-chain program reads, wallet-signed transactions, mainnet mint checks)
- [x] README: setup steps, `.env.example` with no real keys, "How Coingecko API is used", "How Solana is used", what was built from 1 Dec
- [x] CoinGecko attribution wherever the data is shown (CLI, MCP results, HTML report)
- [x] No keys in the repo (`.env*` gitignored, pre-commit hook)
- [x] Repo public (14 Dec; history and Actions logs scanned for keys first: clean)
- [x] 3 screenshots in `apps/guard/README.md` (`apps/guard/docs/`)
- [ ] Demo video, 3 minutes or less
- [ ] Submitted on Superteam Earn before 15 Dec 2026, 23:59 UTC
- [ ] This project entered in one track only (AI Agents)

## Demo video plan (about 2:45)

| Time | Show | Say |
| --- | --- | --- |
| 0:00-0:20 | Title card or the README | "Long-tail tokens dump, holders panic-sell at the bottom. Floor Guard is an agent that borrows against a token's floor instead." |
| 0:20-0:45 | usebats.xyz token page or a diagram | What a BATS floor is: SOL backing per token; borrow 90% of floor value, no liquidation, no interest. |
| 0:45-1:15 | `pnpm scout` | CoinGecko trending Solana pools, mints checked on mainnet, what a floor would cost. Read one real line from the output (numbers change hourly). |
| 1:15-2:00 | `pnpm watch --once` | The guard reads CoinGecko (price, 1h/24h moves, volatility, liquidity) and the BATS vault, finds a dump, borrows instead of selling, and prints why. Point out the data checks (stale or thin data: hold). |
| 2:00-2:20 | `data/report.html` | Every decision with its CoinGecko evidence; the attribution. |
| 2:20-2:40 | Claude Code with the MCP server | Ask: "Should I borrow against my GRAD? Use POPCAT as the market." Claude calls `bats_advise`, then `bats_borrow`. |
| 2:40-2:50 | README | "Paper mode needs only a CoinGecko key. Live mode on devnet with `--live`." |

Optional for the live segment: a funded devnet agent wallet holding GRAD or 4Pbc tokens, then `pnpm watch --live --once`,
which shows a Solscan link.

## Posting on X (after submitting)

Draft: **TODO** (write after the video, link the video and the repo, tag @coingecko and @SuperteamEarn only if the rules ask).
