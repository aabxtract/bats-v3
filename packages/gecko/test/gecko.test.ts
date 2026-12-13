import { test } from "node:test";
import assert from "node:assert/strict";
import { Gecko, changePct, hourlyVolPct, parseOhlcv, parsePools, parseToken } from "../src/index.ts";

test("parseToken reads the JSON:API shape", () => {
  const t = parseToken({
    data: {
      id: "solana_MINT", attributes: { address: "MINT", name: "Cat", symbol: "CAT", decimals: 6, price_usd: "0.0123", fdv_usd: "1230000", market_cap_usd: null, total_reserve_in_usd: "45000.5", volume_usd: { h24: "99000" } },
      relationships: { top_pools: { data: [{ id: "solana_POOL", type: "pool" }] } },
    },
  });
  assert.equal(t.priceUsd, 0.0123);
  assert.equal(t.marketCapUsd, null);
  assert.equal(t.reserveUsd, 45000.5);
  assert.equal(t.topPool, "POOL");
});

test("parseOhlcv sorts oldest first and drops bad rows", () => {
  const c = parseOhlcv({ data: { attributes: { ohlcv_list: [[3600, 1, 1, 1, 2, 10], [0, 1, 1, 1, 1, 10], [7200, 0, 0, 0, 0, 0]] } } });
  assert.deepEqual(c.map((x) => x.c), [1, 2]);
  assert.equal(changePct(c, 1), 100);
  assert.equal(hourlyVolPct(c), null);
});

test("parsePools strips network prefixes", () => {
  const [p] = parsePools({ data: [{ id: "solana_P", attributes: { address: "P", name: "CAT / SOL", base_token_price_usd: "0.5", reserve_in_usd: "100", price_change_percentage: { h1: "-3.5", h24: "12" }, volume_usd: { h24: "5" } }, relationships: { base_token: { data: { id: "solana_CAT" } }, quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } }, dex: { data: { id: "raydium" } } } }] });
  assert.equal(p.baseMint, "CAT");
  assert.equal(p.change1h, -3.5);
  assert.equal(p.dex, "raydium");
});

test("client sends the right key header and switches plan once on a key mix-up", async () => {
  const seen: string[] = [];
  const fake = (async (url: string, init: any) => {
    seen.push(`${new URL(url).origin} ${Object.keys(init.headers).find((h) => h.startsWith("x-cg"))}`);
    if (url.startsWith("https://pro-api")) return new Response(JSON.stringify({ status: { error_code: 10011, error_message: "If you are using Demo API key, please change your root URL from pro-api.coingecko.com to api.coingecko.com" } }), { status: 400 });
    return new Response(JSON.stringify({ solana: { usd: 50, usd_24h_change: -2 } }), { status: 200 });
  }) as typeof fetch;
  const cg = new Gecko({ apiKey: "CG-test", fetch: fake });
  assert.deepEqual(await cg.solUsd(), { at: (await cg.solUsd() as any).at, usd: 50, change24h: -2 });
  assert.deepEqual(seen, ["https://pro-api.coingecko.com x-cg-pro-api-key", "https://api.coingecko.com x-cg-demo-api-key"]);
});

test("concurrent requests with the wrong plan all recover (regression: only the first used to)", async () => {
  const fake = (async (url: string) => {
    await new Promise((r) => setTimeout(r, 5)); // let both requests go out before either fails
    if (url.startsWith("https://pro-api")) return new Response(JSON.stringify({ status: { error_message: "If you are using Demo API key, please change your root URL" } }), { status: 400 });
    return new Response(url.includes("/simple/price") ? JSON.stringify({ solana: { usd: 50 } }) : JSON.stringify({ data: { attributes: { price_usd: "1" } } }), { status: 200 });
  }) as typeof fetch;
  const cg = new Gecko({ apiKey: "CG-test", fetch: fake });
  const [t, s] = await Promise.all([cg.token("MINT"), cg.solUsd()]);
  assert.equal(t.priceUsd, 1);
  assert.equal(s.usd, 50);
  assert.equal(cg.base, "https://api.coingecko.com/api/v3");
});

test("rate limits are retried, other errors are not", async () => {
  let n = 0;
  const fake = (async () => (++n < 2 ? new Response("{}", { status: 429, headers: { "retry-after": "0.01" } }) : new Response(JSON.stringify({ solana: { usd: 7 } })))) as typeof fetch;
  assert.equal((await new Gecko({ apiKey: "k", fetch: fake }).solUsd()).usd, 7);
  const bad = (async () => new Response(JSON.stringify({ status: { error_message: "not found" } }), { status: 404 })) as typeof fetch;
  await assert.rejects(new Gecko({ apiKey: "k", fetch: bad }).token("X"), /CoinGecko 404/);
});
