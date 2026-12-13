// Scout: which long-tail Solana tokens trending on CoinGecko could get a BATS floor today, and what a floor would cost.
//
// CoinGecko gives the trending pools and each token's price, liquidity and volume. The mint itself is read from
// Solana mainnet to apply the BATS attach rules (the program refuses any mint that fails them):
//   - mint authority revoked (a live one could inflate supply and sink the floor)
//   - freeze authority revoked (could freeze escrowed collateral)
//   - Token-2022: only the MetadataPointer and TokenMetadata extensions
import { address, createSolanaRpc } from "@solana/kit";
import { Gecko, type PoolMarket } from "@bats/gecko";

const SKIP = new Set([
  "So11111111111111111111111111111111111111112", // wSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EHFLHUhUkJ7iRJV4hP7kTv";
const ALLOWED_EXT = new Set(["metadataPointer", "tokenMetadata"]);

export interface Candidate {
  symbol: string; name: string; mint: string; pool: string; dex: string | null;
  priceUsd: number; priceSol: number; fdvUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null;
  change1h: number | null; change24h: number | null; poolCreatedAt: string | null;
  supply: number | null; tokenProgram: "spl" | "token-2022" | null;
  eligible: boolean; blockers: string[];
  /** SOL a vault needs so the floor is this percent of today's price (floor counts the whole supply). */
  solForFloor: { pct1: number | null; pct5: number | null; pct10: number | null };
  /** Floor as a percent of today's price if `backingSol` were deposited. */
  floorPctWithBacking: number | null;
}

export interface ScoutResult { generatedAt: string; backingSol: number; solUsd: number; candidates: Candidate[]; coingeckoCalls: number }

export async function scout(cg: Gecko, o: { mainnetRpc: string; limit?: number; backingSol?: number; source?: "trending" | "new" }): Promise<ScoutResult> {
  const before = cg.calls;
  const backingSol = o.backingSol ?? 10;
  const [pools, sol] = await Promise.all([o.source === "new" ? cg.newPools() : cg.trendingPools("24h"), cg.solUsd()]);

  // One pool per token: keep the deepest pool for each long-tail base token.
  const best = new Map<string, PoolMarket>();
  for (const p of pools) {
    if (!p.baseMint || SKIP.has(p.baseMint) || p.priceUsd === null) continue;
    const cur = best.get(p.baseMint);
    if (!cur || (p.reserveUsd ?? 0) > (cur.reserveUsd ?? 0)) best.set(p.baseMint, p);
  }
  const picked = [...best.values()].slice(0, o.limit ?? 15);

  const rpc = createSolanaRpc(o.mainnetRpc);
  const { value: accounts } = await rpc.getMultipleAccounts(picked.map((p) => address(p.baseMint!)), { encoding: "jsonParsed" }).send();

  const candidates = picked.map((p, i): Candidate => {
    const acc = accounts[i] as any;
    const info = acc?.data?.parsed?.info;
    const blockers: string[] = [];
    let tokenProgram: Candidate["tokenProgram"] = null;
    let supply: number | null = null;
    if (!info) blockers.push("mint account not found on mainnet");
    else {
      tokenProgram = acc.data?.program === "spl-token-2022" || String(acc.owner) === TOKEN_2022 ? "token-2022" : "spl";
      supply = Number(info.supply) / 10 ** Number(info.decimals);
      if (info.mintAuthority) blockers.push("mint authority is live");
      if (info.freezeAuthority) blockers.push("freeze authority is live");
      const exts: string[] = (info.extensions ?? []).map((e: any) => e.extension);
      const bad = exts.filter((e) => !ALLOWED_EXT.has(e));
      if (bad.length) blockers.push(`Token-2022 extensions not allowed: ${bad.join(", ")}`);
    }
    const priceSol = p.priceUsd! / sol.usd;
    const cap = supply !== null ? priceSol * supply : null; // fully diluted, in SOL
    const name = p.name.split(" / ")[0] ?? p.name;
    return {
      symbol: name, name: p.name, mint: p.baseMint!, pool: p.pool, dex: p.dex,
      priceUsd: p.priceUsd!, priceSol, fdvUsd: p.fdvUsd, liquidityUsd: p.reserveUsd, volume24hUsd: p.volume24hUsd,
      change1h: p.change1h, change24h: p.change24h, poolCreatedAt: p.createdAt,
      supply, tokenProgram, eligible: !!info && blockers.length === 0, blockers,
      solForFloor: { pct1: cap === null ? null : cap * 0.01, pct5: cap === null ? null : cap * 0.05, pct10: cap === null ? null : cap * 0.1 },
      floorPctWithBacking: cap ? (backingSol / cap) * 100 : null,
    };
  });

  // Eligible first, then by 24h volume.
  candidates.sort((a, b) => Number(b.eligible) - Number(a.eligible) || (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
  return { generatedAt: new Date().toISOString(), backingSol, solUsd: sol.usd, candidates, coingeckoCalls: cg.calls - before };
}
