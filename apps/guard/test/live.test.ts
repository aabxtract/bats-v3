// Live integration tests: real CoinGecko API, Solana mainnet (scout) and the BATS devnet program.
// Skipped unless COINGECKO_API_KEY is set (pnpm test loads the repo .env). About 12 CoinGecko calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSigner } from "@solana/kit";
import { Gecko, type Plan } from "@bats/gecko";
import { BatsAgent } from "@bats/agent";
import { Guard, marketFor, readLog, renderReport, scout } from "../src/index.ts";

const key = process.env.COINGECKO_API_KEY;
const skip = key ? false : "COINGECKO_API_KEY not set";
const cg = key ? new Gecko({ apiKey: key, plan: (process.env.COINGECKO_PLAN as Plan) ?? "pro" }) : null!;
const POPCAT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const GRAD_DEVNET = "4BWyUjhM19iq9BvWdozgP6vmrwsLLRnbeJ4RgGu4RKqZ";

test("CoinGecko market snapshot for a real long-tail token", { skip, timeout: 60_000 }, async () => {
  const m = await marketFor(cg, POPCAT);
  assert.equal(m.token.symbol.toUpperCase(), "POPCAT");
  assert.ok(m.priceUsd > 0 && m.solUsd > 1, "prices are positive");
  assert.ok(Math.abs(m.priceSol - m.priceUsd / m.solUsd) < 1e-12, "SOL price is USD price / SOL-USD");
  assert.ok(m.candles.length >= 20, `hourly candles: ${m.candles.length}`);
  assert.ok(m.candles.every((c, i) => i === 0 || c.t > m.candles[i - 1].t), "candles oldest first");
  assert.equal(typeof m.change24h, "number");
  assert.ok((m.liquidityUsd ?? 0) > 10_000, "POPCAT has real liquidity");
});

test("batch token prices match the token endpoint", { skip, timeout: 60_000 }, async () => {
  const [batch, one] = await Promise.all([cg.tokenPrices([POPCAT]), cg.token(POPCAT)]);
  const a = batch[POPCAT].priceUsd!, b = one.priceUsd!;
  assert.ok(a > 0 && Math.abs(a - b) / b < 0.05, `batch ${a} vs token ${b}`);
});

test("scout: trending pools on CoinGecko, mints checked on mainnet", { skip, timeout: 90_000 }, async () => {
  const r = await scout(cg, { mainnetRpc: process.env.MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com", limit: 8 });
  assert.ok(r.candidates.length > 0, "some trending tokens");
  for (const c of r.candidates) {
    assert.notEqual(c.mint, "So11111111111111111111111111111111111111112");
    assert.ok(c.priceUsd > 0);
    assert.equal(c.eligible, c.blockers.length === 0 && c.supply !== null);
    if (c.eligible) assert.ok(c.solForFloor.pct1! > 0 && Math.abs(c.solForFloor.pct10! - 10 * c.solForFloor.pct1!) < 1e-6 * c.solForFloor.pct10!);
  }
  assert.ok(r.coingeckoCalls <= 3, `scout is cheap: ${r.coingeckoCalls} calls`);
});

test("guard paper pass: real CoinGecko market + real devnet BATS vault, logged with evidence", { skip, timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "bats-guard-"));
  const bats = await BatsAgent.create({ rpcUrl: process.env.BATS_RPC_URL ?? "https://api.devnet.solana.com", signer: await generateKeyPairSigner(), cluster: "devnet", maxLoanSol: 0.5 });
  const g = new Guard(cg, bats, "devnet", false, {
    paperSol: 0.01, policy: { minLoanSol: 0.00005, minLiquidityUsd: 25_000, feeBufferSol: 0.001 },
    positions: [{ label: "GRAD · trending dump", mint: GRAD_DEVNET, market: "trending-dump", paperHoldings: 400_000_000 }],
  }, dir);
  const [e] = await g.tick();
  assert.equal(e.absolute, false, "devnet run uses a reference market, labeled as such");
  assert.ok(e.market_snapshot, `market fetched: ${e.marketError ?? ""}`);
  assert.ok((e.market_snapshot!.liquidityUsd ?? 0) >= 25_000, "picked token meets the liquidity floor");
  assert.ok(["hold", "borrow"].includes(e.decision.action), e.decision.action);
  if (e.decision.action === "borrow") assert.match(e.result.note ?? "", /paper: received/);
  assert.equal(e.decision.evidence.priceToFloor, null, "never compares a reference price with a devnet floor");
  assert.ok(e.decision.reasons.length > 0 && e.source.text.includes("CoinGecko"));
  const log = readLog(dir);
  assert.equal(log.length, 1);
  assert.match(renderReport(log), /Data by CoinGecko API/);
  assert.ok(readFileSync(join(dir, "state-paper.json"), "utf8").includes(GRAD_DEVNET));
});
