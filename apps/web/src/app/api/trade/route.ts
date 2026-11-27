// Build a buy/sell for the user's wallet to sign (the server never holds user keys).
// Venue: the token's Meteora bonding curve until it graduates, then its DAMM v2 pool. Tokens not launched on BATS trade
// through Jupiter in the browser instead (venue "jupiter"), mainnet only.
// Body: { mint, owner, side: "buy" | "sell", amountIn (lamports for buys, raw token units for sells), slippageBps?, quoteOnly? }
import BN from "bn.js";
import { CpAmm, SwapMode as DammSwapMode } from "@meteora-ag/cp-amm-sdk";
import { SwapMode, deriveDbcPoolAddress, getCurrentPoint } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { NATIVE_MINT, TOKEN_PROGRAM_ID, getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, PublicKey, type Transaction } from "@solana/web3.js";
import { dbcClient } from "@bats/launch";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
const bad = (status: number, error: string) => Response.json({ error }, { status });

const hits = new Map<string, number[]>();
function allow(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

async function serialize(conn: Connection, tx: Transaction, owner: PublicKey) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  tx.feePayer = owner;
  return Buffer.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false })).toString("base64");
}

export async function POST(req: Request) {
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  if (!allow(ip, 120, 60_000)) return bad(429, "Too many requests");
  const body = await req.json().catch(() => ({}));
  let mint: PublicKey, owner: PublicKey;
  try {
    mint = new PublicKey(String(body.mint));
    owner = new PublicKey(String(body.owner ?? body.mint));
  } catch {
    return bad(400, "mint/owner must be valid addresses");
  }
  const buy = body.side === "buy";
  if (!buy && body.side !== "sell") return bad(400, "side must be buy or sell");
  let amountIn: bigint;
  try {
    amountIn = BigInt(String(body.amountIn));
  } catch {
    return bad(400, "amountIn must be an integer");
  }
  if (amountIn <= 0n) return bad(400, "amountIn must be positive");
  const slippageBps = Math.min(Math.max(Number(body.slippageBps ?? 100), 10), 1_000);
  const quoteOnly = body.quoteOnly === true;

  const conn = new Connection(requireEnv("RPC_URL"), "confirmed");
  const dbc = dbcClient(conn);
  // DBC_CONFIG may list several configs (comma-separated), like the keeper's.
  let pool: PublicKey | null = null;
  let state: Awaited<ReturnType<typeof dbc.state.getPool>> = null;
  for (const cfg of requireEnv("DBC_CONFIG").split(",")) {
    const candidate = deriveDbcPoolAddress(NATIVE_MINT, mint, new PublicKey(cfg.trim()));
    const st = await dbc.state.getPool(candidate).catch(() => null);
    if (st) { pool = candidate; state = st; break; }
  }
  if (!state || !pool) return Response.json({ venue: "jupiter" }); // not a BATS launch: trade through Jupiter

  if (!quoteOnly) {
    if (buy) {
      const lamports = BigInt(await conn.getBalance(owner, "confirmed"));
      if (lamports < amountIn + 5_000_000n) return bad(400, "Not enough SOL for this buy plus fees and account rent");
    } else {
      const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_PROGRAM_ID);
      const held = (await getAccount(conn, ata, "confirmed", TOKEN_PROGRAM_ID).catch(() => null))?.amount ?? 0n;
      if (held < amountIn) return bad(400, "You can't sell more than you hold");
    }
  }

  const vp = state.poolState;
  const config = (await dbc.state.getPoolConfig(vp.config))!;
  if (!vp.isMigrated) {
    const complete = BigInt(vp.quoteReserve.toString()) >= BigInt(config.migrationQuoteThreshold.toString());
    if (complete) return bad(409, "The curve is complete and moving to its DAMM v2 pool; trading resumes there shortly");
    const quote = dbc.pool.swapQuote2({
      virtualPool: state, config, swapBaseForQuote: !buy, hasReferral: false, eligibleForFirstSwapWithMinFee: false,
      currentPoint: await getCurrentPoint(conn, config.activationType), slippageBps, swapMode: SwapMode.ExactIn,
      amountIn: new BN(amountIn.toString()),
    } as never) as { outputAmount?: BN; minimumAmountOut?: BN };
    const out = { venue: "curve", expectedOut: quote.outputAmount?.toString() ?? null, minOut: quote.minimumAmountOut?.toString() ?? null };
    if (quoteOnly) return Response.json(out);
    const tx = await dbc.pool.swap2({
      owner, pool, swapBaseForQuote: !buy, referralTokenAccount: null, swapMode: SwapMode.ExactIn,
      amountIn: new BN(amountIn.toString()), minimumAmountOut: quote.minimumAmountOut ?? new BN(0),
    } as never);
    return Response.json({ ...out, tx: await serialize(conn, tx, owner) });
  }

  // Graduated: the DAMM v2 pool, found through the keeper's permanently locked LP position.
  const amm = new CpAmm(conn);
  const keeper = new PublicKey(requireEnv("KEEPER_PUBLIC_KEY"));
  let found: { address: PublicKey; state: Awaited<ReturnType<CpAmm["fetchPoolState"]>> } | null = null;
  for (const p of await amm.getPositionsByUser(keeper)) {
    const ps = await amm.fetchPoolState(p.positionState.pool);
    if (ps.tokenAMint.equals(mint) || ps.tokenBMint.equals(mint)) { found = { address: p.positionState.pool, state: ps }; break; }
  }
  if (!found) return Response.json({ venue: "jupiter" });
  const ps = found.state;
  const [inMint, outMint] = buy ? [NATIVE_MINT, mint] : [mint, NATIVE_MINT];
  const slot = await conn.getSlot("confirmed");
  const currentPoint = ps.activationType === 0 ? new BN(slot) : new BN((await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000));
  const q = amm.getQuote2({
    inputTokenMint: inMint, slippage: slippageBps / 100, currentPoint, poolState: ps,
    tokenADecimal: ps.tokenAMint.equals(NATIVE_MINT) ? 9 : 6, tokenBDecimal: ps.tokenBMint.equals(NATIVE_MINT) ? 9 : 6,
    hasReferral: false, swapMode: DammSwapMode.ExactIn, amountIn: new BN(amountIn.toString()),
  } as never) as { outputAmount?: BN; outAmount?: BN; minimumAmountOut?: BN };
  const out = { venue: "damm", expectedOut: (q.outputAmount ?? q.outAmount)?.toString() ?? null, minOut: q.minimumAmountOut?.toString() ?? null };
  if (quoteOnly) return Response.json(out);
  const tx = await amm.swap({
    payer: owner, pool: found.address, inputTokenMint: inMint, outputTokenMint: outMint,
    amountIn: new BN(amountIn.toString()), minimumAmountOut: q.minimumAmountOut ?? new BN(0),
    tokenAMint: ps.tokenAMint, tokenBMint: ps.tokenBMint, tokenAVault: ps.tokenAVault, tokenBVault: ps.tokenBVault,
    tokenAProgram: TOKEN_PROGRAM_ID, tokenBProgram: TOKEN_PROGRAM_ID, referralTokenAccount: null, poolState: ps,
  });
  return Response.json({ ...out, tx: await serialize(conn, tx, owner) });
}
