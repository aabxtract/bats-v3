// Builds the market picture the policy reads, from CoinGecko: token endpoint (price, liquidity, volume, top pool),
// the top pool's hourly candles (1h / 24h moves, realized volatility) and SOL/USD (to price everything in SOL).
import { Gecko, changePct, hourlyVolPct, maxDrawdownPct, type Candle, type TokenMarket } from "@bats/gecko";
import type { Market } from "./policy.ts";

export interface MarketDetail extends Market {
  token: Pick<TokenMarket, "address" | "name" | "symbol" | "fdvUsd" | "marketCapUsd" | "topPool">;
  drawdown24hPct: number | null;
  candles: Candle[];
  calls: number;
}

export async function marketFor(cg: Gecko, address: string): Promise<MarketDetail> {
  const before = cg.calls;
  const [t, sol] = await Promise.all([cg.token(address), cg.solUsd()]);
  if (t.priceUsd === null) throw new Error(`CoinGecko has no price for ${address}`);
  const candles = t.topPool ? await cg.ohlcv(t.topPool, "hour", 25).catch(() => [] as Candle[]) : [];
  // Prefer the candles for moves; fall back to the latest close vs the token price if candles are short.
  return {
    priceUsd: t.priceUsd,
    priceSol: t.priceUsd / sol.usd,
    solUsd: sol.usd,
    change1h: round(changePct(candles, 1)),
    change24h: round(changePct(candles, 24) ?? changePct(candles, candles.length - 1)),
    volHourlyPct: round(hourlyVolPct(candles), 3),
    liquidityUsd: t.reserveUsd,
    volume24hUsd: t.volume24hUsd,
    fetchedAt: Date.now(),
    token: { address: t.address, name: t.name, symbol: t.symbol, fdvUsd: t.fdvUsd, marketCapUsd: t.marketCapUsd, topPool: t.topPool },
    drawdown24hPct: round(maxDrawdownPct(candles)),
    candles,
    calls: cg.calls - before,
  };
}

const round = (x: number | null, d = 2) => (x === null ? null : Number(x.toFixed(d)));
