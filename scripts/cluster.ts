// Network guard for every script that sends transactions: RPC_URL is checked by genesis hash, and mainnet
// needs an explicit --mainnet flag, so a mis-set RPC_URL can never spend real SOL by accident.
const GENESIS: Record<string, "devnet" | "mainnet"> = {
  EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG: "devnet",
  "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d": "mainnet",
};

export async function assertCluster(rpcUrl: string): Promise<"devnet" | "mainnet"> {
  const r = await fetch(rpcUrl, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash" }),
  });
  const hash = ((await r.json()) as { result?: string }).result ?? "";
  const net = GENESIS[hash];
  if (!net) throw new Error(`RPC_URL is neither devnet nor mainnet (genesis ${hash || "unknown"})`);
  if (net === "mainnet" && !process.argv.includes("--mainnet")) {
    throw new Error("RPC_URL points at MAINNET. Re-run with --mainnet if you really mean to spend real SOL.");
  }
  if (net === "mainnet") console.log("*** MAINNET ***");
  return net;
}
