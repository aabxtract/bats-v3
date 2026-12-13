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
//   COINGECKO_API_KEY   optional: enables the market tools (bats_market, bats_advise, bats_scout)
//   COINGECKO_PLAN      pro (default; Analyst, Lite, ...) | demo
//   MAINNET_RPC_URL     scout reads mints on mainnet (default: public endpoint)
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { BatsAgent, explorer, signerFromSecret, type Cluster } from "@bats/agent";
import { ATTRIBUTION, Gecko, type Plan } from "@bats/gecko";
import { DEFAULTS, decide, marketFor, scout } from "@bats/guard";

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

// ---------- market tools (CoinGecko) ----------
const cgKey = env("COINGECKO_API_KEY");
const cg = cgKey ? new Gecko({ apiKey: cgKey, plan: (env("COINGECKO_PLAN") as Plan) ?? "pro" }) : null;
const needCg = () => {
  if (!cg) throw new Error("Market tools need COINGECKO_API_KEY in the MCP server's environment.");
  return cg;
};
const sourced = <T extends object>(x: T) => ({ ...x, source: ATTRIBUTION });
const marketArg = z.string().optional().describe("Mainnet token whose CoinGecko market to use. Default: the mint itself (mainnet). On devnet, pass a real token to use as the market reference.");

tool("bats_market", "Live CoinGecko market for a Solana token: price in USD and SOL, 1h/24h moves, hourly volatility, 24h drawdown, liquidity, volume. If the token has a BATS floor on this cluster, also the price-to-floor ratio.",
  { mint: z.string().describe("Solana token address (mainnet for CoinGecko data)") },
  async ({ mint }) => {
    const { candles, ...m } = await marketFor(needCg(), mint);
    const floor = await bats.token(mint).catch(() => null);
    return sourced({ ...m, candlesUsed: candles.length, bats: floor ? { floorPerTokenSol: floor.floorPerTokenSol, priceToFloor: floor.floorPerTokenSol > 0 ? m.priceSol / floor.floorPerTokenSol : null } : null });
  });

tool("bats_advise", "Floor Guard advice for a token this wallet holds: borrow instead of selling in a dump, repay after a recovery, extend or repay near expiry, redeem when the market is under the floor. Reads CoinGecko and the BATS vault; returns the action, the amount and the numbers behind it. Does not send anything: act with bats_borrow / bats_repay / bats_extend.",
  { mint, market: marketArg, priceAtBorrowUsd: z.number().positive().optional().describe("CoinGecko price when you borrowed, to judge recovery") },
  async ({ mint, market: ref, priceAtBorrowUsd }) => {
    const marketAddr = ref ?? mint;
    const [tok, holdings, walletSol, loans] = await Promise.all([bats.token(mint), bats.balance(mint), bats.solBalance(), bats.loans()]);
    let mk = null, marketError: string | undefined;
    try { mk = await marketFor(needCg(), marketAddr); } catch (e) { marketError = String((e as Error).message ?? e); }
    const l = loans.find((x) => x.mint === mint);
    const loan = l ? { collateral: Number(l.collateral) / 10 ** tok.decimals, owedSol: l.owedSol, expiresAt: Date.parse(l.expiresAt), priceAtBorrowUsd } : null;
    const decision = decide({
      market: mk, floorSol: tok.floorPerTokenSol, absolute: marketAddr === mint, holdings, walletSol, loan,
      canLendSol: Math.max(tok.vaultCanLendSol, tok.pool?.availableSol ?? 0), now: Date.now(),
    }, { ...DEFAULTS, maxLoanSol });
    return sourced({ ...decision, marketError, market: marketAddr, next: decision.action === "hold" || decision.action === "let_expire" ? null : `bats_${decision.action}` });
  });

tool("bats_redeem", "Burn whole tokens for SOL at the floor, minus 2%. Worth it when the market price is under the floor (see bats_advise).",
  { mint, amount: z.string().describe("Whole tokens to redeem") }, async (a) => withLink(await bats.redeem(a)));

tool("bats_scout", "Trending (or new) long-tail Solana tokens on CoinGecko that can get a BATS floor today: mint and freeze authority checked on mainnet, and the SOL a vault needs for a floor at 1/5/10% of the price.",
  { limit: z.number().int().min(1).max(30).optional(), backingSol: z.number().positive().optional().describe("Show the floor this much backing would set (default 10)"), source: z.enum(["trending", "new"]).optional() },
  async (a) => sourced(await scout(needCg(), { mainnetRpc: env("MAINNET_RPC_URL") ?? "https://api.mainnet-beta.solana.com", ...a })));

await server.connect(new StdioServerTransport());
console.error(`BATS MCP ready: ${bats.me} on ${cluster}, max loan ${maxLoanSol} SOL`);
