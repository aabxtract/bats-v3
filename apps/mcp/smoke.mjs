// Smoke test: connect to the BATS MCP server like an AI client would, list tools, call them on devnet.
// Usage (WSL): BATS_KEYPAIR=~/.config/solana/id.json node smoke.mjs [borrow]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", "src/server.ts"],
  env: { ...process.env, BATS_CLUSTER: "devnet", BATS_MAX_LOAN_SOL: "0.001" },
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "0.0.1" });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  console.log(`\n# ${name} ${JSON.stringify(args)}${r.isError ? "  [error]" : ""}\n${text.slice(0, 700)}`);
  return JSON.parse(text || "{}");
};

const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));
const GRAD = "4BWyUjhM19iq9BvWdozgP6vmrwsLLRnbeJ4RgGu4RKqZ";
await call("bats_wallet");
await call("bats_token", { mint: GRAD });
await call("bats_quote", { mint: GRAD, amount: "1000000" });
await call("bats_loans");
if (process.env.COINGECKO_API_KEY) {
  const POPCAT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
  await call("bats_market", { mint: POPCAT });
  await call("bats_advise", { mint: GRAD, market: POPCAT });
  await call("bats_scout", { limit: 3 });
}
if (process.argv[2] === "borrow") {
  await call("bats_quote", { mint: GRAD, amount: "400000000", source: "vault" });
  await call("bats_borrow", { mint: GRAD, amount: "400000000", days: 1, source: "vault" });
  await call("bats_loans");
  await call("bats_repay", { mint: GRAD, source: "vault" });
  await call("bats_loans");
}
await client.close();
