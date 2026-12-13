#!/usr/bin/env node
// BATS Floor Guard CLI.
//
//   node src/cli.ts scout [--limit 15] [--backing 10] [--new] [--json]   trending long-tail tokens that can get a BATS floor
//   node src/cli.ts market <mint>                                       CoinGecko market snapshot for a Solana token
//   node src/cli.ts watch [--config guard.config.json] [--once] [--live] [--interval 300]
//   node src/cli.ts report                                              writes data/report.html from the decision log
//
// Environment: COINGECKO_API_KEY (required), COINGECKO_PLAN (pro | demo, default pro), BATS_CLUSTER (devnet | mainnet),
// BATS_RPC_URL, MAINNET_RPC_URL (scout mint checks), BATS_KEYPAIR (live mode only), BATS_MAX_LOAN_SOL.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyPairSigner } from "@solana/kit";
import { ATTRIBUTION, Gecko, type Plan } from "@bats/gecko";
import { BatsAgent, signerFromSecret, type Cluster } from "@bats/agent";
import { Guard, readLog, type GuardConfig, type LogEntry } from "./guard.ts";
import { marketFor } from "./market.ts";
import { scout } from "./scout.ts";
import { renderReport } from "./report.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const args = process.argv.slice(2);
const cmd = args[0];
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string, d?: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : d;
};
const env = (k: string) => process.env[k] || undefined;

const cluster: Cluster = env("BATS_CLUSTER") === "mainnet" ? "mainnet" : "devnet";
const rpcUrl = env("BATS_RPC_URL") ?? (cluster === "mainnet" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com");
const mainnetRpc = env("MAINNET_RPC_URL") ?? "https://api.mainnet-beta.solana.com";
const dataDir = resolve(opt("data", join(root, "data"))!);

function gecko() {
  const apiKey = env("COINGECKO_API_KEY");
  if (!apiKey) {
    console.error("Set COINGECKO_API_KEY in the repo's .env (see apps/guard/.env.example).");
    process.exit(1);
  }
  return new Gecko({ apiKey, plan: (env("COINGECKO_PLAN") as Plan) ?? "pro" });
}

const n = (x: number | null | undefined, d = 4) =>
  x === null || x === undefined ? "n/a"
    : x !== 0 && Math.abs(x) < 1e-6 ? x.toExponential(2)
    : Number(x.toPrecision(d)).toLocaleString("en-US", { maximumFractionDigits: 12 });
const usd = (x: number | null | undefined) => (x === null || x === undefined ? "n/a" : `$${x >= 1000 ? Math.round(x).toLocaleString("en-US") : n(x)}`);
const pct = (x: number | null | undefined) => (x === null || x === undefined ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`);
const attribution = () => console.log(`\n${ATTRIBUTION.text} (${ATTRIBUTION.url})`);

async function main() {
  mkdirSync(dataDir, { recursive: true });
  if (cmd === "scout") {
    const cg = gecko();
    const r = await scout(cg, { mainnetRpc, limit: Number(opt("limit", "15")), backingSol: Number(opt("backing", "10")), source: flag("new") ? "new" : "trending" });
    writeFileSync(join(dataDir, "scout.json"), JSON.stringify(r, null, 2));
    if (flag("json")) return console.log(JSON.stringify(r, null, 2));
    console.log(`BATS scout: ${flag("new") ? "new" : "trending"} Solana pools on CoinGecko, mints checked on mainnet. SOL = ${usd(r.solUsd)}\n`);
    for (const c of r.candidates) {
      console.log(`${c.eligible ? "ELIGIBLE " : "blocked  "} ${c.symbol.padEnd(12)} ${c.mint}`);
      console.log(`          price ${usd(c.priceUsd)} (1h ${pct(c.change1h)}, 24h ${pct(c.change24h)})  liquidity ${usd(c.liquidityUsd)}  vol 24h ${usd(c.volume24hUsd)}  FDV ${usd(c.fdvUsd)}`);
      if (c.eligible) {
        console.log(`          floor at 1% / 5% / 10% of price needs ${n(c.solForFloor.pct1)} / ${n(c.solForFloor.pct5)} / ${n(c.solForFloor.pct10)} SOL; ${r.backingSol} SOL sets it at ${n(c.floorPctWithBacking, 3)}%`);
      } else console.log(`          ${c.blockers.join("; ")}`);
    }
    console.log(`\n${r.candidates.filter((c) => c.eligible).length} of ${r.candidates.length} can get a BATS floor today. ${r.coingeckoCalls} CoinGecko calls. Saved to data/scout.json`);
    return attribution();
  }

  if (cmd === "market") {
    const mint = args[1];
    if (!mint) throw new Error("usage: market <solana token address>");
    const m = await marketFor(gecko(), mint);
    const { candles, ...rest } = m;
    console.log(JSON.stringify({ ...rest, candles: candles.length }, null, 2));
    return attribution();
  }

  if (cmd === "watch") {
    const cfgPath = resolve(opt("config", join(root, "guard.config.json"))!);
    const cfg: GuardConfig = JSON.parse(readFileSync(cfgPath, "utf8"));
    const live = flag("live");
    let signer;
    if (live) {
      const keyPath = env("BATS_KEYPAIR");
      if (!keyPath) throw new Error("--live needs BATS_KEYPAIR (the agent wallet's keypair file).");
      ({ signer } = await signerFromSecret(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8")))));
    } else signer = await generateKeyPairSigner(); // paper mode only reads the chain
    const maxLoanSol = Number(env("BATS_MAX_LOAN_SOL") ?? cfg.policy?.maxLoanSol ?? 0.5);
    cfg.policy = { ...cfg.policy, maxLoanSol };
    const bats = await BatsAgent.create({ rpcUrl, signer, cluster, maxLoanSol });
    const guard = new Guard(gecko(), bats, cluster, live, cfg, dataDir);
    const interval = Number(opt("interval", String(cfg.intervalSec ?? 300)));
    console.log(`BATS Floor Guard: ${live ? `LIVE, wallet ${signer.address}` : "paper mode (no transactions)"} on ${cluster}, ${cfg.positions.length} position(s), max loan ${maxLoanSol} SOL`);
    for (;;) {
      for (const e of await guard.tick()) print(e);
      if (flag("once")) break;
      console.log(`\nnext check in ${interval}s (Ctrl+C to stop)`);
      await new Promise((r) => setTimeout(r, interval * 1000));
    }
    writeFileSync(join(dataDir, "report.html"), renderReport(readLog(dataDir)));
    console.log(`\nDecision log: ${guard.logPath}\nReport: ${join(dataDir, "report.html")}`);
    return attribution();
  }

  if (cmd === "report") {
    const path = join(dataDir, "report.html");
    writeFileSync(path, renderReport(readLog(dataDir)));
    return console.log(`Wrote ${path}`);
  }

  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 9).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
}

function print(e: LogEntry) {
  const m = e.market_snapshot;
  const d = e.decision;
  console.log(`\n[${e.at}] ${e.label}  ${d.action.toUpperCase()}  ${d.summary}`);
  if (m) console.log(`  CoinGecko: ${m.token.symbol} ${usd(m.priceUsd)} (${n(m.priceSol)} SOL)  1h ${pct(m.change1h)}  24h ${pct(m.change24h)}  vol/h ${m.volHourlyPct ?? "n/a"}%  liquidity ${usd(m.liquidityUsd)}${e.absolute ? "" : `  [market reference ${e.market.slice(0, 6)}…]`}`);
  else console.log(`  CoinGecko: ${e.marketError ?? "no data"}`);
  console.log(`  BATS: floor ${n(d.evidence.floorSol as number)} SOL/token, lender can fund ${n(d.evidence.canLendSol as number)} SOL; wallet ${n(e.wallet.sol)} SOL, ${n(e.wallet.holdings)} tokens${e.wallet.loan ? `, loan owes ${n(e.wallet.loan.owedSol)} SOL` : ""}`);
  for (const r of d.reasons) console.log(`  - ${r}`);
  const res = e.result;
  console.log(`  => ${res.ok ? (res.explorer ?? res.note ?? "ok") : `FAILED: ${res.error}`}`);
}

main().catch((e) => {
  console.error(String(e?.message ?? e));
  process.exitCode = 1; // not process.exit(): on Windows it can abort while fetch handles are closing
});
