// @bats/gecko: the CoinGecko API calls BATS agents make. Plain fetch, no dependencies.
//
//   const cg = new Gecko({ apiKey: process.env.COINGECKO_API_KEY! });       // Pro/Analyst key (default)
//   const cg = new Gecko({ apiKey, plan: "demo" });                          // free Demo key
//   await cg.token("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pB263");          // price, liquidity, volume, top pool
//   await cg.ohlcv(pool, "hour", 25);                                         // candles for volatility and moves
//
// Everything is Solana (network id "solana"). Numbers come back as numbers (CoinGecko sends many as strings).

export type Plan = "pro" | "demo";
export const NETWORK = "solana";

/** Attribution shown next to any CoinGecko data (CLI output, MCP results, the HTML report). */
export const ATTRIBUTION = {
  text: "Data by CoinGecko API · On-chain data provided by GeckoTerminal",
  url: "https://www.coingecko.com/en/api?utm_source=bats&utm_medium=referral",
};

export interface GeckoOptions {
  apiKey: string;
  /** "pro" (Analyst, Lite and other paid plans) or "demo" (free). Default: pro. Switches once on its own if the key is the other kind. */
  plan?: Plan;
  fetch?: typeof fetch;
  /** Retries on 429 / 5xx. Default 3. */
  retries?: number;
}

export interface TokenMarket {
  address: string; name: string; symbol: string; decimals: number | null;
  priceUsd: number | null; fdvUsd: number | null; marketCapUsd: number | null;
  /** Liquidity across the token's pools, USD. */ reserveUsd: number | null;
  volume24hUsd: number | null; totalSupply: number | null;
  /** The pool CoinGecko ranks first for this token (used for candles). */ topPool: string | null;
}
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
export interface PoolMarket {
  pool: string; name: string; baseMint: string | null; quoteMint: string | null; dex: string | null;
  priceUsd: number | null; fdvUsd: number | null; marketCapUsd: number | null; reserveUsd: number | null;
  volume24hUsd: number | null; change1h: number | null; change24h: number | null; createdAt: string | null;
}
export interface TokenPrice { priceUsd: number | null; change24h: number | null; volume24hUsd: number | null; reserveUsd: number | null; marketCapUsd: number | null }
export interface TokenSafety { gtScore: number | null; holders: number | null; mintAuthority: string | null; freezeAuthority: string | null; raw: Record<string, unknown> }

export class GeckoError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const num = (x: unknown): number | null => {
  if (x === null || x === undefined || x === "") return null;
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) ? n : null;
};
/** "solana_ABC..." -> "ABC..." */
const stripNet = (id: unknown): string | null => (typeof id === "string" ? id.replace(/^solana_/, "") : null);
const pick = <T>(map: Record<string, T> | undefined, key: string): T | undefined => {
  if (!map) return undefined;
  if (key in map) return map[key];
  const k = Object.keys(map).find((x) => x.toLowerCase() === key.toLowerCase());
  return k ? map[k] : undefined;
};

export class Gecko {
  private key: string;
  private plan: Plan;
  private switched = false;
  private f: typeof fetch;
  private retries: number;
  private solCache: { at: number; usd: number; change24h: number | null } | null = null;
  /** API calls made by this client (shown in logs so usage is visible). */
  calls = 0;

  constructor(o: GeckoOptions) {
    if (!o.apiKey) throw new Error("Set COINGECKO_API_KEY (get one at https://www.coingecko.com/en/api).");
    this.key = o.apiKey;
    this.plan = o.plan ?? "pro";
    this.f = o.fetch ?? fetch;
    this.retries = o.retries ?? 3;
  }

  get base() {
    return this.plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  }

  /** GET a path (with query) and return parsed JSON. Retries rate limits, and fixes a pro/demo key mix-up once. */
  async get<T = any>(path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      this.calls++;
      const planUsed = this.plan;
      const header = planUsed === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";
      const r = await this.f(`${this.base}${path}`, { headers: { accept: "application/json", [header]: this.key } });
      const text = await r.text();
      let body: any = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
      if (r.ok) return body as T;

      const err = body?.status?.error_message ?? body?.error;
      const msg = (typeof err === "string" ? err : err ? JSON.stringify(err) : "") || text.slice(0, 200);
      // A Demo key sent to the Pro root URL (or the reverse) gets 400/401 with a message about the root URL.
      // Concurrent requests can all hit this: whichever lands first switches the plan, the rest just retry on it.
      if ((r.status === 400 || r.status === 401) && /root url|demo api key|pro api key/i.test(String(msg))) {
        if (planUsed !== this.plan) { attempt--; continue; }
        if (!this.switched) {
          this.plan = planUsed === "pro" ? "demo" : "pro";
          this.switched = true;
          attempt--;
          continue;
        }
      }
      if ((r.status === 429 || r.status >= 500) && attempt < this.retries) {
        const wait = Number(r.headers.get("retry-after")) * 1000 || 1500 * 2 ** attempt;
        await new Promise((res) => setTimeout(res, Math.min(wait, 20_000)));
        continue;
      }
      throw new GeckoError(r.status, `CoinGecko ${r.status} on ${path.split("?")[0]}: ${msg || r.statusText}`);
    }
  }

  /** SOL/USD and its 24h change. Cached for 60 s: every SOL-denominated number is converted with it. */
  async solUsd(): Promise<{ usd: number; change24h: number | null }> {
    if (this.solCache && Date.now() - this.solCache.at < 60_000) return this.solCache;
    const j = await this.get("/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true");
    const usd = num(j?.solana?.usd);
    if (usd === null) throw new GeckoError(502, "CoinGecko returned no SOL price");
    this.solCache = { at: Date.now(), usd, change24h: num(j?.solana?.usd_24h_change) };
    return this.solCache;
  }

  /** Prices for up to 30 Solana token addresses in one call. */
  async tokenPrices(addresses: string[]): Promise<Record<string, TokenPrice>> {
    if (addresses.length === 0) return {};
    const q = "include_market_cap=true&include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true";
    const j = await this.get(`/onchain/simple/networks/${NETWORK}/token_price/${addresses.join(",")}?${q}`);
    const a = j?.data?.attributes ?? {};
    const out: Record<string, TokenPrice> = {};
    for (const addr of addresses) {
      out[addr] = {
        priceUsd: num(pick(a.token_prices, addr)),
        change24h: num(pick(a.h24_price_change_percentage, addr)),
        volume24hUsd: num(pick(a.h24_volume_usd, addr)),
        reserveUsd: num(pick(a.total_reserve_in_usd, addr)),
        marketCapUsd: num(pick(a.market_cap_usd, addr)),
      };
    }
    return out;
  }

  /** One token's market: price, FDV, liquidity, 24h volume, supply and top pool. */
  async token(address: string): Promise<TokenMarket> {
    const j = await this.get(`/onchain/networks/${NETWORK}/tokens/${address}?include=top_pools`);
    return parseToken(j);
  }

  /** Token safety facts CoinGecko tracks (GT score, holders, mint/freeze authority). Fields vary by token, so `raw` is kept. */
  async tokenInfo(address: string): Promise<TokenSafety> {
    const j = await this.get(`/onchain/networks/${NETWORK}/tokens/${address}/info`);
    const a = j?.data?.attributes ?? {};
    return {
      gtScore: num(a.gt_score), holders: num(a.holders?.count),
      mintAuthority: a.mint_authority ?? null, freezeAuthority: a.freeze_authority ?? null, raw: a,
    };
  }

  /** Candles for a pool, oldest first, priced in USD for the pool's base token. */
  async ohlcv(pool: string, timeframe: "minute" | "hour" | "day" = "hour", limit = 25, aggregate = 1): Promise<Candle[]> {
    const j = await this.get(`/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}&currency=usd&token=base`);
    return parseOhlcv(j);
  }

  /** Solana pools trending on CoinGecko right now. */
  async trendingPools(duration: "5m" | "1h" | "6h" | "24h" = "24h"): Promise<PoolMarket[]> {
    const j = await this.get(`/onchain/networks/${NETWORK}/trending_pools?include=base_token,quote_token,dex&duration=${duration}&page=1`);
    return parsePools(j);
  }

  /** The newest Solana pools CoinGecko has indexed. */
  async newPools(): Promise<PoolMarket[]> {
    const j = await this.get(`/onchain/networks/${NETWORK}/new_pools?include=base_token,quote_token,dex&page=1`);
    return parsePools(j);
  }
}

// ---------- parsers (exported for tests) ----------
export function parseToken(j: any): TokenMarket {
  const d = j?.data ?? {};
  const a = d.attributes ?? {};
  const top = d.relationships?.top_pools?.data?.[0]?.id;
  return {
    address: a.address ?? stripNet(d.id) ?? "", name: a.name ?? "", symbol: a.symbol ?? "", decimals: num(a.decimals),
    priceUsd: num(a.price_usd), fdvUsd: num(a.fdv_usd), marketCapUsd: num(a.market_cap_usd), reserveUsd: num(a.total_reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24), totalSupply: num(a.normalized_total_supply ?? null), topPool: stripNet(top),
  };
}

export function parseOhlcv(j: any): Candle[] {
  const list: unknown[][] = j?.data?.attributes?.ohlcv_list ?? [];
  return list
    .map((r) => ({ t: Number(r[0]) * 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]) }))
    .filter((c) => Number.isFinite(c.t) && Number.isFinite(c.c) && c.c > 0)
    .sort((x, y) => x.t - y.t);
}

export function parsePools(j: any): PoolMarket[] {
  return (j?.data ?? []).map((d: any) => {
    const a = d.attributes ?? {};
    const r = d.relationships ?? {};
    return {
      pool: a.address ?? stripNet(d.id) ?? "", name: a.name ?? "",
      baseMint: stripNet(r.base_token?.data?.id), quoteMint: stripNet(r.quote_token?.data?.id), dex: stripNet(r.dex?.data?.id),
      priceUsd: num(a.base_token_price_usd), fdvUsd: num(a.fdv_usd), marketCapUsd: num(a.market_cap_usd), reserveUsd: num(a.reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24), change1h: num(a.price_change_percentage?.h1), change24h: num(a.price_change_percentage?.h24),
      createdAt: a.pool_created_at ?? null,
    } satisfies PoolMarket;
  });
}

// ---------- math on candles ----------
/** Percent change from the close `hours` candles back to the last close (hourly candles). */
export function changePct(candles: Candle[], back: number): number | null {
  if (candles.length <= back) return null;
  const last = candles[candles.length - 1].c;
  const prev = candles[candles.length - 1 - back].c;
  return prev > 0 ? ((last - prev) / prev) * 100 : null;
}

/** Standard deviation of hourly log returns, in percent (realized volatility per hour). */
export function hourlyVolPct(candles: Candle[]): number | null {
  if (candles.length < 3) return null;
  const r: number[] = [];
  for (let i = 1; i < candles.length; i++) r.push(Math.log(candles[i].c / candles[i - 1].c));
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v) * 100;
}

/** Largest drop from a high to a later low across the candles, in percent (positive number). */
export function maxDrawdownPct(candles: Candle[]): number | null {
  if (candles.length < 2) return null;
  let peak = candles[0].h, dd = 0;
  for (const c of candles) {
    peak = Math.max(peak, c.h);
    dd = Math.max(dd, (peak - c.l) / peak);
  }
  return dd * 100;
}
