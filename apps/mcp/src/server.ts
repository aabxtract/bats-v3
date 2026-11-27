#!/usr/bin/env node
// BATS MCP server: gives an AI agent (Claude, Cursor, any MCP client) tools to borrow SOL against tokens it holds,
// repay, extend, and lend into pools, signing with its own wallet. Runs over stdio.
//
// Environment:
//   BATS_KEYPAIR        path to the agent wallet's Solana CLI keypair file (required)
//   BATS_CLUSTER        devnet (default) | mainnet
//   BATS_RPC_URL        RPC endpoint (default: the public endpoint for the cluster)
//   BATS_MAX_LOAN_SOL   ceiling per loan in SOL (default 0.5). The agent can't borrow more in one go.
//   BATS_MAX_LEND_SOL   ceiling per lending deposit in SOL (default 0.5)
//   HELIUS_API_KEY      optional: enables private loans (SOL paid into a Helius Privacy Rings balance)
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { BatsAgent, explorer, signerFromSecret, type Cluster } from "@bats/agent";

const env = (k: string) => process.env[k];
const keyPath = env("BATS_KEYPAIR");
if (!keyPath) {
  console.error("Set BATS_KEYPAIR to the agent wallet's keypair file.");
  process.exit(1);
}
const cluster: Cluster = env("BATS_CLUSTER") === "mainnet" ? "mainnet" : "devnet";
const rpcUrl = env("BATS_RPC_URL") ?? (cluster === "mainnet" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com");
const { signer, seed } = await signerFromSecret(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));
const maxLoanSol = Number(env("BATS_MAX_LOAN_SOL") ?? "0.5");
const maxLendSol = Number(env("BATS_MAX_LEND_SOL") ?? "0.5");
const bats = await BatsAgent.create({ rpcUrl, signer, cluster, maxLoanSol, maxLendSol, heliusApiKey: env("HELIUS_API_KEY"), privateSeed: seed });

const server = new McpServer({ name: "bats", version: "0.1.0" });
const json = (x: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) }] });
const tool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, run: (a: z.infer<z.ZodObject<S>>) => Promise<unknown>) =>
  server.registerTool(name, { description, inputSchema: shape }, (async (a: z.infer<z.ZodObject<S>>) => {
    try {
      return json(await run(a));
    } catch (e) {
      return { ...json({ error: String((e as Error)?.message ?? e) }), isError: true };
    }
  }) as never);
const withLink = (r: { signature: string }) => ({ ...r, explorer: explorer(r.signature, cluster) });
const mint = z.string().describe("Token mint address");
const source = z.enum(["vault", "pool"]).optional().describe("Lend from the token's vault or its lending pool. Default: pool when it can fund the loan.");

tool("bats_wallet", "The agent wallet's address, SOL balance, network and limits.", {}, async () => {
  const { value } = await bats.rpc.getBalance(bats.me).send();
  return { address: bats.me, sol: Number(value) / 1e9, cluster, maxLoanSol, maxLendSol, privateLoans: !!env("HELIUS_API_KEY") };
});

tool("bats_tokens", "List tokens that have a BATS floor (you can borrow against these).", {}, async () => {
  const mints = await bats.tokens();
  return Promise.all(mints.slice(0, 25).map((m) => bats.token(m).catch(() => ({ mint: m }))));
});

tool("bats_token", "A token's floor (SOL per token you can always cash out at), backing, and how much its vault and lending pool can lend.", { mint },
  ({ mint }) => bats.token(mint));

tool("bats_quote", "Quote a loan: lock `amount` whole tokens, see the SOL you'd receive (90% of floor value minus a 2% fee) and what you'd owe. No interest, no liquidation.",
  { mint, amount: z.string().describe("Collateral in whole tokens, e.g. \"2000000\""), source },
  (a) => bats.quote(a));

tool("bats_borrow", "Borrow SOL against tokens this wallet holds. Locks the collateral until repaid; if never repaid, the wallet keeps the SOL and the collateral is burned at expiry. Respects the per-loan ceiling.",
  {
    mint, amount: z.string().describe("Collateral in whole tokens"), days: z.number().int().min(1).max(30).describe("Loan length, 1-30 days"), source,
    private: z.boolean().optional().describe("Pay the SOL into the wallet's private Helius Privacy Rings balance (needs HELIUS_API_KEY)"),
  },
  async (a) => withLink(await bats.borrow(a)));

tool("bats_repay", "Repay a loan in full and get the collateral back. Works even after expiry, until the loan is settled.", { mint, source },
  async (a) => withLink(await bats.repay(a)));

tool("bats_extend", "Move a loan's expiry to `days` from now. Pays the 2% fee again. Only before expiry.",
  { mint, days: z.number().int().min(1).max(30), source }, async (a) => withLink(await bats.extend(a)));

tool("bats_loans", "This wallet's open loans on BATS, with what's owed and when they expire.", {}, () => bats.loans());

tool("bats_lend", "Deposit SOL into a token's lending pool to earn a share of loan fees. Respects the per-deposit ceiling.",
  { mint, sol: z.number().positive() }, async (a) => withLink(await bats.lend(a)));

tool("bats_withdraw", "Withdraw SOL from a token's lending pool (everything withdrawable if `sol` is omitted).",
  { mint, sol: z.number().positive().optional() }, async (a) => withLink(await bats.withdraw(a)));

tool("bats_position", "This wallet's lending position in a token's pool, valued now.", { mint }, ({ mint }) => bats.position(mint));

await server.connect(new StdioServerTransport());
console.error(`BATS MCP ready: ${bats.me} on ${cluster}, max loan ${maxLoanSol} SOL`);
