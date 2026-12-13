import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, decide, type Market, type PolicyInput } from "../src/policy.ts";

const now = Date.parse("2026-12-13T12:00:00Z");
const market = (o: Partial<Market> = {}): Market => ({
  priceUsd: 0.01, priceSol: 0.01 / 50, solUsd: 50, change1h: 0, change24h: 0, volHourlyPct: 2, liquidityUsd: 500_000, volume24hUsd: 1e6, fetchedAt: now, ...o,
});
const base = (o: Partial<PolicyInput> = {}): PolicyInput => ({
  market: market(), floorSol: 0.0001, absolute: true, holdings: 1000, walletSol: 1, loan: null, canLendSol: 10, now, ...o,
});

test("calm market: hold", () => {
  assert.equal(decide(base()).action, "hold");
});

test("24h dump: borrow against half the holdings instead of selling", () => {
  const d = decide(base({ market: market({ change24h: -40 }) }));
  assert.equal(d.action, "borrow");
  assert.equal(d.amount, 500);
  assert.equal(d.days, DEFAULTS.termDays);
  assert.equal(d.evidence.borrowPrincipalSol, 0.045); // 500 * 0.0001 * 0.9
  assert.ok(d.reasons.some((r) => r.includes("CoinGecko")));
});

test("1h dump triggers too", () => {
  assert.equal(decide(base({ market: market({ change1h: -15 }) })).action, "borrow");
});

test("loan size respects the agent's cap and the lender's capacity", () => {
  const d = decide(base({ holdings: 1e7, market: market({ change24h: -50 }), canLendSol: 0.09 }));
  assert.equal(d.action, "borrow");
  assert.equal(d.amount, 1000); // 0.09 / (0.0001 * 0.9)
});

test("thin or stale CoinGecko data: never act", () => {
  assert.equal(decide(base({ market: market({ change24h: -60, liquidityUsd: 500 }) })).action, "hold");
  assert.equal(decide(base({ market: market({ change24h: -60, fetchedAt: now - 3_600_000 }) })).action, "hold");
  assert.equal(decide(base({ market: null })).action, "hold");
});

test("market under the floor: redeem beats selling", () => {
  const d = decide(base({ market: market({ priceSol: 0.00005 }) }));
  assert.equal(d.action, "redeem");
  assert.equal(d.amount, 250);
});

test("paper run with a reference market never compares price to floor", () => {
  const d = decide(base({ absolute: false, market: market({ priceSol: 0.00005 }) }));
  assert.equal(d.action, "hold");
  assert.equal(d.evidence.priceToFloor, null);
});

test("recovery after a guard loan: repay", () => {
  const loan = { collateral: 500, owedSol: 0.045, expiresAt: now + 5 * 86_400_000, priceAtBorrowUsd: 0.008 };
  assert.equal(decide(base({ loan, market: market({ priceUsd: 0.0099 }) })).action, "repay"); // +23.75%
  assert.equal(decide(base({ loan, market: market({ priceUsd: 0.009 }) })).action, "hold"); // +12.5%
});

test("near expiry: repay if the wallet can, else extend when worth it", () => {
  const loan = { collateral: 500, owedSol: 0.045, expiresAt: now + 3_600_000 };
  assert.equal(decide(base({ loan })).action, "repay");
  const d = decide(base({ loan, walletSol: 0.001 }));
  assert.equal(d.action, "extend");
  assert.equal(d.evidence.extendFeeSol, 0.0009);
});

test("expiry handling works even without market data", () => {
  const loan = { collateral: 500, owedSol: 0.045, expiresAt: now + 3_600_000 };
  assert.equal(decide(base({ loan, market: null })).action, "repay");
});
