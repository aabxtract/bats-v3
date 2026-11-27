// Lending pools: lenders deposit SOL for shares; pool loans use the same terms as vault loans, with 1% of the 2% fee
// staying in the pool (lenders' yield). Unpaid pool loans are settled by redeeming the collateral at the floor.
import { AccountRole, getAddressDecoder, getAddressEncoder, getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";
import {
  FLOOR_PROGRAM, SYSTEM_PROGRAM, LOAN_LEN, ORIGINATION_BPS, ORIG_TREASURY_BPS, ORIG_CREATOR_BPS, BPS,
  ata, configPda, createAtaIdempotentIx, decodeLoan, rentExempt, borrowQuote, type LoanState,
} from "./index.ts";
import type { Fetcher, VaultView } from "./client.ts";

export const POOL_LEN = 96;
export const POSITION_LEN = 80;
export const MAX_POOL_COLLATERAL_BPS = 4_000n;
export const MIN_FIRST_POOL_DEPOSIT = 10_000_000n;

const enc = getAddressEncoder();
const dec = getAddressDecoder();
const te = new TextEncoder();
const pda = async (seeds: Uint8Array[]) => (await getProgramDerivedAddress({ programAddress: FLOOR_PROGRAM, seeds }))[0];
export const poolPda = (mint: Address) => pda([te.encode("pool"), enc.encode(mint) as Uint8Array]);
export const positionPda = (pool: Address, owner: Address) => pda([te.encode("lend"), enc.encode(pool) as Uint8Array, enc.encode(owner) as Uint8Array]);
export const poolLoanPda = (pool: Address, borrower: Address) => pda([te.encode("ploan"), enc.encode(pool) as Uint8Array, enc.encode(borrower) as Uint8Array]);

// ---------- decoders ----------
const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export interface PoolState { mint: Address; totalShares: bigint; lent: bigint; locked: bigint }
export function decodePool(d: Uint8Array): PoolState {
  if (d.length !== POOL_LEN || d[0] !== 4) throw new Error("not a BATS pool account");
  const v = view(d);
  return { mint: dec.decode(d.subarray(2, 34)), totalShares: v.getBigUint64(34, true), lent: v.getBigUint64(42, true), locked: v.getBigUint64(50, true) };
}
export interface PositionState { pool: Address; owner: Address; shares: bigint }
export function decodePosition(d: Uint8Array, pool: Address, owner: Address): PositionState {
  if (d.length !== POSITION_LEN || d[0] !== 5) throw new Error("not a BATS lender position");
  return { pool, owner, shares: view(d).getBigUint64(66, true) };
}
export function decodePoolLoan(d: Uint8Array): LoanState {
  if (d.length !== LOAN_LEN || d[0] !== 6) throw new Error("not a BATS pool loan");
  const copy = Uint8Array.from(d);
  copy[0] = 3;
  return decodeLoan(copy);
}

// ---------- math (mirrors the program) ----------
export const poolSharesFor = (amount: bigint, value: bigint, totalShares: bigint) =>
  totalShares === 0n || value === 0n ? amount : (amount * totalShares) / value;
export const poolAmountFor = (shares: bigint, value: bigint, totalShares: bigint) =>
  totalShares === 0n ? 0n : (shares * value) / totalShares;
/** Pool loan quote: same as a vault loan; `toPool` is the lenders' share of the fee, which never leaves the pool. */
export function poolBorrowQuote(collateral: bigint, backing: bigint, supply: bigint, hasCreator: boolean) {
  const q = borrowQuote(collateral, backing, supply, hasCreator);
  return { ...q, toPool: q.principal - q.toBorrower - q.toTreasury - q.toCreator };
}
export function poolExtendFee(principal: bigint, hasCreator: boolean) {
  const fee = (principal * ORIGINATION_BPS) / BPS;
  const toTreasury = (principal * ORIG_TREASURY_BPS) / BPS;
  const toCreator = hasCreator ? (principal * ORIG_CREATOR_BPS) / BPS : 0n;
  return { fee, toTreasury, toCreator, toPool: fee - toTreasury - toCreator };
}

// ---------- instruction builders ----------
const W = AccountRole.WRITABLE, R = AccountRole.READONLY, WS = AccountRole.WRITABLE_SIGNER, RS = AccountRole.READONLY_SIGNER;
const u64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const i64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, n, true); return b; };
const ix = (accounts: [Address, AccountRole][], data: number[]): Instruction => ({
  programAddress: FLOOR_PROGRAM, accounts: accounts.map(([address, role]) => ({ address, role })), data: Uint8Array.from(data),
});

export const poolInitIx = (a: { payer: Address; vault: Address; pool: Address; mint: Address }) =>
  ix([[a.payer, WS], [a.vault, R], [a.pool, W], [a.mint, R], [SYSTEM_PROGRAM, R]], [11]);
export const poolDepositIx = (a: { lender: Address; config: Address; pool: Address; position: Address; lamports: bigint }) =>
  ix([[a.lender, WS], [a.config, R], [a.pool, W], [a.position, W], [SYSTEM_PROGRAM, R]], [12, ...u64(a.lamports)]);
export const poolWithdrawIx = (a: { lender: Address; pool: Address; position: Address; shares: bigint }) =>
  ix([[a.lender, WS], [a.pool, W], [a.position, W]], [13, ...u64(a.shares)]);
export const poolBorrowIx = (a: {
  borrower: Address; borrowerToken: Address; escrow: Address; mint: Address; vault: Address; pool: Address; loan: Address;
  config: Address; treasury: Address; creator: Address; tokenProgram: Address; collateral: bigint; termSecs: bigint;
}) =>
  ix(
    [
      [a.borrower, WS], [a.borrowerToken, W], [a.escrow, W], [a.mint, R], [a.vault, R], [a.pool, W], [a.loan, W],
      [a.config, R], [a.treasury, W], [a.creator, W], [a.tokenProgram, R], [SYSTEM_PROGRAM, R],
    ],
    [14, ...u64(a.collateral), ...i64(a.termSecs)],
  );
export const poolRepayIx = (a: { borrower: Address; borrowerToken: Address; escrow: Address; mint: Address; pool: Address; loan: Address; tokenProgram: Address }) =>
  ix([[a.borrower, WS], [a.borrowerToken, W], [a.escrow, W], [a.mint, R], [a.pool, W], [a.loan, W], [a.tokenProgram, R], [SYSTEM_PROGRAM, R]], [15]);
export const poolSettleIx = (a: {
  caller: Address; vault: Address; pool: Address; loan: Address; escrow: Address; mint: Address; borrower: Address;
  config: Address; treasury: Address; tokenProgram: Address;
}) =>
  ix(
    [[a.caller, RS], [a.vault, W], [a.pool, W], [a.loan, W], [a.escrow, W], [a.mint, W], [a.borrower, W], [a.config, R], [a.treasury, W], [a.tokenProgram, R]],
    [16],
  );
export const poolExtendIx = (a: { borrower: Address; vault: Address; pool: Address; loan: Address; config: Address; treasury: Address; creator: Address; termSecs: bigint }) =>
  ix([[a.borrower, WS], [a.vault, R], [a.pool, W], [a.loan, W], [a.config, R], [a.treasury, W], [a.creator, W], [SYSTEM_PROGRAM, R]], [17, ...i64(a.termSecs)]);

// ---------- views + actions ----------
export interface PoolView {
  mint: Address; pool: Address; state: PoolState | null; lamports: bigint;
  /** SOL held above rent (withdrawable or lendable now). */ available: bigint;
  /** available + lent: what all shares are worth together. */ value: bigint;
}
export async function loadPool(fetch: Fetcher, v: VaultView): Promise<PoolView> {
  const pool = await poolPda(v.mint);
  const [p] = await fetch([pool]);
  if (!p || p.owner !== FLOOR_PROGRAM) return { mint: v.mint, pool, state: null, lamports: 0n, available: 0n, value: 0n };
  const state = decodePool(p.data);
  const available = p.lamports - rentExempt(POOL_LEN, v.rent);
  return { mint: v.mint, pool, state, lamports: p.lamports, available, value: available + state.lent };
}
export async function loadPosition(fetch: Fetcher, pool: Address, owner: Address): Promise<PositionState | null> {
  const [p] = await fetch([await positionPda(pool, owner)]);
  return p && p.owner === FLOOR_PROGRAM ? decodePosition(p.data, pool, owner) : null;
}
export async function loadPoolLoan(fetch: Fetcher, mint: Address, borrower: Address): Promise<LoanState | null> {
  const [l] = await fetch([await poolLoanPda(await poolPda(mint), borrower)]);
  return l && l.owner === FLOOR_PROGRAM && l.data[0] === 6 ? decodePoolLoan(l.data) : null;
}
/** The lender's stake, in lamports, at the pool's current value. */
export function positionValue(pv: PoolView, pos: PositionState | null): bigint {
  if (!pos || !pv.state) return 0n;
  return poolAmountFor(pos.shares, pv.value, pv.state.totalShares);
}

/** Deposit, creating the pool (and its escrow) first if this token has none yet. */
export async function poolDepositIxs(v: VaultView, pv: PoolView, a: { lender: Address; lamports: bigint }): Promise<Instruction[]> {
  const ixs: Instruction[] = [];
  if (!pv.state) {
    ixs.push(poolInitIx({ payer: a.lender, vault: v.vaultAddress, pool: pv.pool, mint: v.mint }));
    ixs.push(createAtaIdempotentIx({ payer: a.lender, ata: await ata(pv.pool, v.mint, v.vault.tokenProgram), owner: pv.pool, mint: v.mint, tokenProgram: v.vault.tokenProgram }));
  }
  ixs.push(poolDepositIx({ lender: a.lender, config: await configPda(), pool: pv.pool, position: await positionPda(pv.pool, a.lender), lamports: a.lamports }));
  return ixs;
}
export async function poolWithdrawIxs(pv: PoolView, a: { lender: Address; shares: bigint }): Promise<Instruction[]> {
  return [poolWithdrawIx({ lender: a.lender, pool: pv.pool, position: await positionPda(pv.pool, a.lender), shares: a.shares })];
}
export async function poolBorrowIxs(v: VaultView, pv: PoolView, a: { borrower: Address; collateral: bigint; termSecs: bigint }) {
  const quote = poolBorrowQuote(a.collateral, v.floor.backing, v.floor.supply, v.vault.creator !== null);
  const escrow = await ata(pv.pool, v.mint, v.vault.tokenProgram);
  const ixs = [
    createAtaIdempotentIx({ payer: a.borrower, ata: escrow, owner: pv.pool, mint: v.mint, tokenProgram: v.vault.tokenProgram }),
    poolBorrowIx({
      borrower: a.borrower, borrowerToken: await ata(a.borrower, v.mint, v.vault.tokenProgram), escrow, mint: v.mint,
      vault: v.vaultAddress, pool: pv.pool, loan: await poolLoanPda(pv.pool, a.borrower), config: await configPda(),
      treasury: v.config.treasury, creator: v.vault.creator ?? v.config.treasury, tokenProgram: v.vault.tokenProgram,
      collateral: a.collateral, termSecs: a.termSecs,
    }),
  ];
  return { ixs, quote };
}
/** Most a pool can lend right now for a new loan (pays out principal minus the lenders' fee share). */
export function poolMaxPrincipal(pv: PoolView): bigint {
  // out = principal - toPool, with toPool >= 1% of principal: principal <= available / 0.99
  return pv.state ? (pv.available * 100n) / 99n : 0n;
}
export async function poolRepayIxs(v: VaultView, a: { borrower: Address }): Promise<Instruction[]> {
  const pool = await poolPda(v.mint);
  return [
    poolRepayIx({
      borrower: a.borrower, borrowerToken: await ata(a.borrower, v.mint, v.vault.tokenProgram),
      escrow: await ata(pool, v.mint, v.vault.tokenProgram), mint: v.mint, pool, loan: await poolLoanPda(pool, a.borrower),
      tokenProgram: v.vault.tokenProgram,
    }),
  ];
}
export async function poolExtendIxs(v: VaultView, a: { borrower: Address; termSecs: bigint }): Promise<Instruction[]> {
  const pool = await poolPda(v.mint);
  return [
    poolExtendIx({
      borrower: a.borrower, vault: v.vaultAddress, pool, loan: await poolLoanPda(pool, a.borrower), config: await configPda(),
      treasury: v.config.treasury, creator: v.vault.creator ?? v.config.treasury, termSecs: a.termSecs,
    }),
  ];
}
export async function poolSettleIxs(v: VaultView, a: { caller: Address; borrower: Address }): Promise<Instruction[]> {
  const pool = await poolPda(v.mint);
  return [
    poolSettleIx({
      caller: a.caller, vault: v.vaultAddress, pool, loan: await poolLoanPda(pool, a.borrower),
      escrow: await ata(pool, v.mint, v.vault.tokenProgram), mint: v.mint, borrower: a.borrower, config: await configPda(),
      treasury: v.config.treasury, tokenProgram: v.vault.tokenProgram,
    }),
  ];
}
