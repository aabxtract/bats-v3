# BATS MCP server

Lets an AI agent borrow SOL against tokens it holds, repay, extend, and lend into pools, signing with **its own
wallet**. Any MCP client works: Claude Code, Claude Desktop, Cursor, and others.

Loans are the same as on usebats.xyz: up to 90% of the collateral's floor value, a 2% fee, no interest, no price oracle,
no liquidation. If a loan is never repaid, the agent keeps the SOL and the collateral is burned at expiry.

## Tools

| Tool | What it does |
| --- | --- |
| `bats_wallet` | Address, SOL balance, network and limits |
| `bats_tokens` / `bats_token` | Tokens with a floor; a token's floor, backing and lending capacity |
| `bats_quote` | What a loan against N tokens pays and costs, and whether the vault or pool can fund it |
| `bats_borrow` | Lock tokens, receive SOL (optionally into a private balance) |
| `bats_repay` / `bats_extend` | Repay in full / push out the expiry |
| `bats_loans` | Open loans for this wallet |
| `bats_lend` / `bats_withdraw` / `bats_position` | Lending pools: deposit, withdraw, see your stake |

## Setup

Give the agent a wallet of its own and fund it with only what it should be able to use.

```bash
solana-keygen new -o ~/agent-wallet.json
```

Environment:

| Variable | |
| --- | --- |
| `BATS_KEYPAIR` | Path to the agent's keypair file (required) |
| `BATS_CLUSTER` | `devnet` (default) or `mainnet` |
| `BATS_RPC_URL` | RPC endpoint (defaults to the public one; a Helius URL is more reliable) |
| `BATS_MAX_LOAN_SOL` | Most the agent may borrow in one loan (default 0.5) |
| `BATS_MAX_LEND_SOL` | Most it may deposit in one go (default 0.5) |
| `HELIUS_API_KEY` | Optional: enables private loans (Helius Privacy Rings) |

### Claude Code

```bash
claude mcp add bats -e BATS_KEYPAIR=$HOME/agent-wallet.json -e BATS_MAX_LOAN_SOL=0.5 -- node --no-warnings /path/to/bats/apps/mcp/src/server.ts
```

### Claude Desktop / Cursor (`mcpServers` config)

```json
{
  "mcpServers": {
    "bats": {
      "command": "node",
      "args": ["--no-warnings", "/path/to/bats/apps/mcp/src/server.ts"],
      "env": { "BATS_KEYPAIR": "/home/you/agent-wallet.json", "BATS_CLUSTER": "devnet", "BATS_MAX_LOAN_SOL": "0.5" }
    }
  }
}
```

Needs Node 22.6+ (runs TypeScript directly). From the repo root, `pnpm install` first.

## In code

`@bats/agent` is the same thing as a library:

```ts
import { BatsAgent, signerFromSecret } from "@bats/agent";
const { signer } = await signerFromSecret(secretKeyBytes);
const bats = await BatsAgent.create({ rpcUrl, signer, maxLoanSol: 0.5 });
await bats.quote({ mint, amount: "2000000" });
await bats.borrow({ mint, amount: "2000000", days: 7 });
await bats.repay({ mint });
```

## Test

`smoke.mjs` connects as an MCP client and calls the tools on devnet (`node smoke.mjs`, add `borrow` to borrow and repay
a tiny amount).
