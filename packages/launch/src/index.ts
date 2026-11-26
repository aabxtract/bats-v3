/**
 * BATS v3 launchpad on Meteora DBC (ported from the v1 repo, minus the transfer hook).
 *
 * - One DBC config for the whole launchpad: plain SPL token, no mint authority (Immutable), so the
 *   floor program accepts the mint. All trading fees go to the partner (feeClaimer = the BATS fee router);
 *   the keeper sends each token's `floor_bps` share into its vault and holds the creator's share.
 * - A launch is ONE transaction: DBC createPool + BATS init_vault(floor_bps, creator) + escrow ATA, co-signed by
 *   the launch authority. Keeping it in one transaction means nobody can attach the new mint (floor_bps = 0)
 *   between pool creation and the vault.
 */
import BN from "bn.js";
import {
  ActivationType, BaseFeeMode, CollectFeeMode, DynamicBondingCurveClient, MigrationFeeOption, MigrationOption,
  TokenAuthorityOption, TokenDecimal, TokenType, buildCurveWithMarketCap, deriveDbcPoolAddress,
  type ConfigParameters,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { NATIVE_MINT, createAssociatedTokenAccountIdempotentInstruction, createBurnCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CpAmm } from "@meteora-ag/cp-amm-sdk";
import {
  ComputeBudgetProgram, PublicKey, Transaction, TransactionInstruction, TransactionMessage, VersionedTransaction,
  type Connection, type Keypair,
} from "@solana/web3.js";
import { address, type Instruction } from "@solana/kit";
import * as B from "@bats/sdk";

export const TOKEN_DECIMALS = 6;
export const TOTAL_SUPPLY = 1_000_000_000;
/** Floor share presets offered in the UI (bps of creator fees). Custom must be >= 2000. */
export const FLOOR_PRESETS = [3_000, 5_000, 8_000] as const;

export interface ConfigOptions {
  initialMarketCap: number; // SOL
  migrationMarketCap: number; // SOL
  tradingFeeBps: number;
}
/**
 * The common launchpad curve (pump.fun's): 1B supply, ~28 SOL starting market cap, graduation after ~85 SOL
 * raised (~410 SOL market cap, ~$69K at ~$170/SOL). buildCurveWithMarketCap(28, 410) graduates at 84.95 SOL.
 */
export const DEFAULT_CONFIG: ConfigOptions = { initialMarketCap: 28, migrationMarketCap: 410, tradingFeeBps: 100 };

export function buildConfigParams(o: ConfigOptions = DEFAULT_CONFIG): ConfigParameters {
  if (!(o.migrationMarketCap > o.initialMarketCap && o.initialMarketCap > 0)) throw new Error("bad market caps");
  return buildCurveWithMarketCap({
    token: {
      tokenType: TokenType.SPLToken,
      tokenBaseDecimal: TokenDecimal.SIX,
      tokenQuoteDecimal: TokenDecimal.NINE,
      tokenAuthorityOption: TokenAuthorityOption.Immutable, // no mint authority: required by the floor program
      totalTokenSupply: TOTAL_SUPPLY,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerLinear,
        feeSchedulerParam: { startingFeeBps: o.tradingFeeBps, endingFeeBps: o.tradingFeeBps, numberOfPeriod: 0, totalDuration: 0 },
      },
      dynamicFeeEnabled: false,
      collectFeeMode: CollectFeeMode.QuoteToken, // fees in SOL
      creatorTradingFeePercentage: 0, // everything to the fee router; it pays the creator their share
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2,
      migrationFeeOption: MigrationFeeOption.FixedBps100,
      migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
    },
    liquidityDistribution: {
      partnerPermanentLockedLiquidityPercentage: 100, // keeper claims DAMM v2 LP fees after graduation
      partnerLiquidityPercentage: 0,
      creatorPermanentLockedLiquidityPercentage: 0,
      creatorLiquidityPercentage: 0,
    },
    lockedVesting: { totalLockedVestingAmount: 0, numberOfVestingPeriod: 0, cliffUnlockAmount: 0, totalVestingDuration: 0, cliffDurationFromMigrationTime: 0 },
    activationType: ActivationType.Timestamp,
    initialMarketCap: o.initialMarketCap,
    migrationMarketCap: o.migrationMarketCap,
  } as any);
}

const dbcCache = new WeakMap<Connection, DynamicBondingCurveClient>();
export function dbcClient(conn: Connection): DynamicBondingCurveClient {
  let c = dbcCache.get(conn);
  if (!c) dbcCache.set(conn, (c = new DynamicBondingCurveClient(conn, "confirmed")));
  return c;
}

/** kit Instruction -> web3.js TransactionInstruction. */
export function toLegacy(ix: Instruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: (ix.accounts ?? []).map((a) => ({ pubkey: new PublicKey(a.address), isSigner: a.role >= 2, isWritable: a.role === 1 || a.role === 3 })),
    data: Buffer.from(ix.data ?? []),
  });
}

export interface LaunchInput {
  connection: Connection;
  config: PublicKey;
  creator: PublicKey;
  mint: Keypair;
  /** Server-held key that may create launchpad vaults (config.launch_authority). It can't move funds. */
  launchAuthority: Keypair;
  name: string;
  symbol: string;
  uri: string;
  floorBps: number;
}

export function validateLaunch(i: Pick<LaunchInput, "name" | "symbol" | "uri" | "floorBps">): string[] {
  const e: string[] = [];
  if (!(i.name.length > 0 && i.name.length <= 32)) e.push("name must be 1-32 characters");
  if (!/^[A-Za-z0-9]{1,10}$/.test(i.symbol)) e.push("ticker must be 1-10 letters or digits");
  if (i.uri.length > 200) e.push("metadata URI too long");
  if (!(Number.isInteger(i.floorBps) && i.floorBps >= B.MIN_FLOOR_BPS && i.floorBps <= 10_000)) e.push("floor share must be 20%-100%");
  return e;
}

/** One v0 transaction, signed by the new mint; the creator's wallet signs and sends it. */
export async function buildLaunchTransaction(i: LaunchInput) {
  const problems = validateLaunch(i);
  if (problems.length) throw new Error(problems.join("; "));
  const poolTx = await dbcClient(i.connection).creator.createPool({
    baseMint: i.mint.publicKey, config: i.config, name: i.name, symbol: i.symbol, uri: i.uri,
    payer: i.creator, poolCreator: i.creator,
  });
  const mint = address(i.mint.publicKey.toBase58());
  const floorIxs = await B.attachIxs({
    payer: address(i.creator.toBase58()), mint, tokenProgram: B.TOKEN_PROGRAM, floorBps: i.floorBps,
    launchpad: { launchAuthority: address(i.launchAuthority.publicKey.toBase58()), creator: address(i.creator.toBase58()) },
  });
  const { blockhash, lastValidBlockHeight } = await i.connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    payerKey: i.creator,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ...poolTx.instructions,
      ...floorIxs.map(toLegacy),
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  if (tx.serialize().length > 1232) throw new Error(`launch transaction too large (${tx.serialize().length} bytes)`);
  tx.sign([i.mint, i.launchAuthority]);
  return { tx, lastValidBlockHeight, mint: i.mint.publicKey, pool: deriveDbcPoolAddress(NATIVE_MINT, i.mint.publicKey, i.config) };
}

/**
 * Keeper fee routing for one launchpad pool, atomically: claim the pool's partner fees to the keeper, then
 * `deposit` the floor share into the vault. The creator's share stays with the keeper (recorded in the ledger)
 * until claimed. Returns null when there is nothing to claim.
 */
export async function buildFeeRouteTransaction(conn: Connection, keeper: PublicKey, pool: PublicKey, mint: PublicKey, floorBps: number) {
  const dbc = dbcClient(conn);
  const state = await dbc.state.getPool(pool);
  if (!state) throw new Error(`pool ${pool.toBase58()} not found`);
  const fee = BigInt(state.poolState.partnerQuoteFee.toString());
  if (fee === 0n) return null;
  const toFloor = (fee * BigInt(floorBps)) / 10_000n;
  const claim = await dbc.partner.claimPartnerTradingFee2({
    feeClaimer: keeper, payer: keeper, pool, receiver: keeper, maxBaseAmount: new BN(0), maxQuoteAmount: new BN(fee.toString()),
  });
  const deposit = toFloor > 0n
    ? (await B.backIxs({ depositor: address(keeper.toBase58()), mint: address(mint.toBase58()), lamports: toFloor })).map(toLegacy)
    : [];
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: keeper, recentBlockhash: blockhash, instructions: [...claim.instructions, ...deposit] }).compileToV0Message();
  return { tx: new VersionedTransaction(msg), lastValidBlockHeight, fee, toFloor, toCreator: fee - toFloor };
}

// ---------- After graduation (pool migrated to Meteora DAMM v2) ----------
// The keeper owns the permanently locked LP position (partnerPermanentLockedLiquidityPercentage = 100), which
// earns fees in both tokens. Step 1 claims them to the keeper; the exact amounts come from that transaction's own
// balance changes. Step 2 deposits the floor share of the SOL into the vault and burns the token-side fees
// (burning lowers supply, so it raises the floor too). The creator's SOL share is held like curve fees.

/** True once the DBC pool has migrated. */
export async function isGraduated(conn: Connection, pool: PublicKey): Promise<boolean> {
  const s = await dbcClient(conn).state.getPool(pool);
  return !!s && Number((s as any).isMigrated ?? (s as any).poolState?.isMigrated ?? 0) !== 0;
}

export async function keeperPositions(conn: Connection, keeper: PublicKey, mint: PublicKey) {
  const amm = new CpAmm(conn);
  const out = [];
  for (const p of await amm.getPositionsByUser(keeper)) {
    const pool = await amm.fetchPoolState(p.positionState.pool);
    if (pool.tokenAMint.equals(mint) || pool.tokenBMint.equals(mint)) out.push({ ...p, poolAddress: p.positionState.pool, pool });
  }
  return out;
}

/** Step 1 for each keeper position on this mint: a legacy tx claiming LP fees to the keeper. */
export async function buildGraduatedClaims(conn: Connection, keeper: PublicKey, mint: PublicKey): Promise<Transaction[]> {
  const amm = new CpAmm(conn);
  const owner = async (m: PublicKey) => (await conn.getAccountInfo(m))!.owner;
  const txs: Transaction[] = [];
  for (const pos of await keeperPositions(conn, keeper, mint)) {
    const p = pos.pool;
    const tx = await amm.claimPositionFee2({
      owner: keeper, receiver: keeper, pool: pos.poolAddress, position: pos.position, positionNftAccount: pos.positionNftAccount,
      tokenAMint: p.tokenAMint, tokenBMint: p.tokenBMint, tokenAVault: p.tokenAVault, tokenBVault: p.tokenBVault,
      tokenAProgram: await owner(p.tokenAMint), tokenBProgram: await owner(p.tokenBMint),
    });
    // Make sure the keeper's token account exists so the claim can't fail on it.
    tx.instructions.unshift(createAssociatedTokenAccountIdempotentInstruction(keeper, getAssociatedTokenAddressSync(mint, keeper), keeper, mint));
    txs.push(tx);
  }
  return txs;
}

/** Exact fees a confirmed claim transaction paid the keeper: SOL (net of the network fee) and base tokens. */
export async function claimedAmounts(conn: Connection, sig: string, keeper: PublicKey, mint: PublicKey) {
  const t = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  const meta = t?.meta;
  if (!t || !meta) throw new Error(`claim ${sig} not found`);
  const keys = t.transaction.message.getAccountKeys({ accountKeysFromLookups: meta.loadedAddresses ?? undefined });
  const i = keys.staticAccountKeys.findIndex((k) => k.equals(keeper));
  const sol = BigInt(meta.postBalances[i] - meta.preBalances[i] + (i === 0 ? meta.fee : 0));
  const bal = (list: typeof meta.postTokenBalances) =>
    BigInt(list?.find((b) => b.mint === mint.toBase58() && b.owner === keeper.toBase58())?.uiTokenAmount.amount ?? "0");
  return { sol: sol > 0n ? sol : 0n, tokens: bal(meta.postTokenBalances) - bal(meta.preTokenBalances) };
}

/** Step 2: floor share of SOL into the vault (deposit) + burn token fees, one v0 tx. Null if nothing to do. */
export async function buildGraduatedForward(conn: Connection, keeper: PublicKey, mint: PublicKey, floorBps: number, sol: bigint, tokens: bigint) {
  const toFloor = (sol * BigInt(floorBps)) / 10_000n;
  const ixs: TransactionInstruction[] = [];
  if (toFloor > 0n) ixs.push(...(await B.backIxs({ depositor: address(keeper.toBase58()), mint: address(mint.toBase58()), lamports: toFloor })).map(toLegacy));
  if (tokens > 0n) ixs.push(createBurnCheckedInstruction(getAssociatedTokenAddressSync(mint, keeper), mint, keeper, tokens, TOKEN_DECIMALS));
  if (!ixs.length) return null;
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: keeper, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  return { tx: new VersionedTransaction(msg), lastValidBlockHeight, toFloor, toCreator: sol - toFloor, burned: tokens };
}
