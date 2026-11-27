// Devnet lending-pool cycle through the MCP server: lend -> borrow from the pool -> repay -> withdraw.
// Usage (WSL): BATS_KEYPAIR=... BATS_RPC_URL=... node pool-e2e.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", "src/server.ts"],
  env: { ...process.env, BATS_CLUSTER: "devnet", BATS_MAX_LOAN_SOL: "0.001", BATS_MAX_LEND_SOL: "0.05" },
  stderr: "inherit",
});
const client = new Client({ name: "pool-e2e", version: "0.0.1" });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  console.log(`\n# ${name} ${JSON.stringify(args)}${r.isError ? "  [error]" : ""}\n${text.slice(0, 600)}`);
  if (r.isError) throw new Error(`${name} failed`);
  return JSON.parse(text || "{}");
};

const GRAD = "4BWyUjhM19iq9BvWdozgP6vmrwsLLRnbeJ4RgGu4RKqZ";
await call("bats_lend", { mint: GRAD, sol: 0.02 });
await call("bats_position", { mint: GRAD });
await call("bats_token", { mint: GRAD });
await call("bats_quote", { mint: GRAD, amount: "200000000", source: "pool" });
await call("bats_borrow", { mint: GRAD, amount: "200000000", days: 1, source: "pool" });
await call("bats_loans");
await call("bats_position", { mint: GRAD });
await call("bats_repay", { mint: GRAD, source: "pool" });
await call("bats_position", { mint: GRAD });
await call("bats_withdraw", { mint: GRAD });
await call("bats_position", { mint: GRAD });
await client.close();
