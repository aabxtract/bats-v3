// @bats/sdk — PDAs, instruction builders, account decoders and quote math for the BATS floor program.
// Every number here mirrors programs/floor/src/lib.rs. If you change a constant there, change it here.
import {
  address,
  getAddressEncoder,
  getAddressDecoder,
  getProgramDerivedAddress,
  AccountRole,
  type Address,
  type Instruction,
} from "@solana/kit";

export const FLOOR_PROGRAM = address("DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2");
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
export const TOKEN_PROGRAM = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const BPF_LOADER_UPGRADEABLE = address("BPFLoaderUpgradeab1e11111111111111111111111");
export const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

// ---------- Parameters (bps) ----------
export const BPS = 10_000n;
export const REDEEM_FEE_BPS = 200n;
export const REDEEM_TREASURY_BPS = 50n;
export const ORIGINATION_BPS = 200n;
export const ORIG_TREASURY_BPS = 50n;
export const ORIG_CREATOR_BPS = 50n;
export const MAX_LTV_BPS = 9_000n;
export const MAX_DEBT_BPS = 5_000n;
export const MIN_FLOOR_BPS = 2_000;
export const MIN_TERM = 86_400n;
export const MAX_TERM = 30n * 86_400n;

export const CONFIG_LEN = 112;
export const VAULT_LEN = 120;
export const LOAN_LEN = 96;

export const RENT_SYSVAR = address("SysvarRent111111111111111111111111111111111");
export interface RentParams { lamportsPerByteYear: bigint; exemptionThreshold: number }
/** Decode the Rent sysvar. Read it from chain: the rate is not the same on every cluster/version. */
export function decodeRent(d: Uint8Array): RentParams {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return { lamportsPerByteYear: v.getBigUint64(0, true), exemptionThreshold: v.getFloat64(8, true) };
}
/** Same as `Rent::minimum_balance` in the runtime. */
export function rentExempt(len: number, rent: RentParams): bigint {
  return BigInt(Math.floor(Number((128n + BigInt(len)) * rent.lamportsPerByteYear) * rent.exemptionThreshold));
}

export const ERRORS: Record<number, string> = {
  1: "InvalidInstruction", 2: "BadAccount", 3: "BadMint", 4: "MintAuthorityLive",
  5: "FreezeAuthorityLive", 6: "ExtensionNotAllowed", 7: "Paused", 8: "CapExceeded",
  9: "ZeroAmount", 10: "InsufficientLiquidity", 11: "DebtCapExceeded", 12: "BadTerm",
  13: "LoanExists", 14: "LoanNotExpired", 15: "LoanExpired", 16: "Unauthorized",
  17: "CreatorAlreadySet", 18: "BadFloorShare", 19: "MathOverflow", 20: "PoolCapExceeded", 21: "PoolTooSmall",
};

const enc = getAddressEncoder();
const dec = getAddressDecoder();
const te = new TextEncoder();

// ---------- PDAs ----------
export async function configPda(): Promise<Address> {
  return (await getProgramDerivedAddress({ programAddress: FLOOR_PROGRAM, seeds: [te.encode("config")] }))[0];
}
export async function vaultPda(mint: Address): Promise<Address> {
  return (await getProgramDerivedAddress({ programAddress: FLOOR_PROGRAM, seeds: [te.encode("vault"), enc.encode(mint)] }))[0];
}
export async function loanPda(vault: Address, borrower: Address): Promise<Address> {
  return (
    await getProgramDerivedAddress({
      programAddress: FLOOR_PROGRAM,
      seeds: [te.encode("loan"), enc.encode(vault), enc.encode(borrower)],
    })
  )[0];
}
export async function programDataPda(): Promise<Address> {
  return (await getProgramDerivedAddress({ programAddress: BPF_LOADER_UPGRADEABLE, seeds: [enc.encode(FLOOR_PROGRAM)] }))[0];
}
/** Associated token account (works for PDA owners and both token programs). */
export async function ata(owner: Address, mint: Address, tokenProgram: Address): Promise<Address> {
  return (
    await getProgramDerivedAddress({
      programAddress: ATA_PROGRAM,
      seeds: [enc.encode(owner), enc.encode(tokenProgram), enc.encode(mint)],
    })
  )[0];
}

// ---------- Decoders ----------
const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const key = (d: Uint8Array, at: number) => dec.decode(d.subarray(at, at + 32));
const ZERO_KEY = "11111111111111111111111111111111";

export interface ConfigState { admin: Address; treasury: Address; maxBacking: bigint; paused: boolean; launchAuthority: Address }
export function decodeConfig(d: Uint8Array): ConfigState {
  if (d.length !== CONFIG_LEN || d[0] !== 1) throw new Error("not a BATS config account");
  return { admin: key(d, 2), treasury: key(d, 34), maxBacking: view(d).getBigUint64(66, true), paused: d[74] !== 0, launchAuthority: key(d, 75) };
}

export interface VaultState {
  mint: Address; tokenProgram: Address; creator: Address | null; floorBps: number; debt: bigint; createdAt: bigint;
}
export function decodeVault(d: Uint8Array): VaultState {
  if (d.length !== VAULT_LEN || d[0] !== 2) throw new Error("not a BATS vault account");
  const v = view(d);
  const creator = key(d, 66);
  return {
    mint: key(d, 2), tokenProgram: key(d, 34), creator: creator === ZERO_KEY ? null : creator,
    floorBps: v.getUint16(98, true), debt: v.getBigUint64(100, true), createdAt: v.getBigInt64(108, true),
  };
}

export interface LoanState { vault: Address; borrower: Address; collateral: bigint; principal: bigint; expiresAt: bigint }
export function decodeLoan(d: Uint8Array): LoanState {
  if (d.length !== LOAN_LEN || d[0] !== 3) throw new Error("not a BATS loan account");
  const v = view(d);
  return {
    vault: key(d, 2), borrower: key(d, 34), collateral: v.getBigUint64(66, true),
    principal: v.getBigUint64(74, true), expiresAt: v.getBigInt64(82, true),
  };
}

export interface MintInfo { supply: bigint; decimals: number; mintAuthority: boolean; freezeAuthority: boolean }
export function decodeMint(d: Uint8Array): MintInfo {
  const v = view(d);
  return {
    mintAuthority: v.getUint32(0, true) !== 0, supply: v.getBigUint64(36, true),
    decimals: d[44], freezeAuthority: v.getUint32(46, true) !== 0,
  };
}

// ---------- Floor + quote math (identical rounding to the program) ----------
export interface Floor { backing: bigint; liquid: bigint; supply: bigint; /** lamports per base unit, as a float */ floor: number }
export function floorOf(vaultLamports: bigint, debt: bigint, supply: bigint, rent: RentParams): Floor {
  const liquid = vaultLamports - rentExempt(VAULT_LEN, rent);
  const backing = liquid + debt;
  return { backing, liquid, supply, floor: supply === 0n ? 0 : Number(backing) / Number(supply) };
}

export function redeemQuote(amount: bigint, backing: bigint, supply: bigint) {
  const gross = (amount * backing) / supply;
  const fee = (gross * REDEEM_FEE_BPS) / BPS;
  return { gross, toHolder: gross - fee, toTreasury: (gross * REDEEM_TREASURY_BPS) / BPS };
}

export function borrowQuote(collateral: bigint, backing: bigint, supply: bigint, hasCreator: boolean) {
  const principal = (((collateral * backing) / supply) * MAX_LTV_BPS) / BPS;
  const orig = (principal * ORIGINATION_BPS) / BPS;
  return {
    principal,
    toBorrower: principal - orig,
    toTreasury: (principal * ORIG_TREASURY_BPS) / BPS,
    toCreator: hasCreator ? (principal * ORIG_CREATOR_BPS) / BPS : 0n,
  };
}

/** Largest principal the vault will still lend, given the 50% debt cap and liquid SOL. */
export function maxNewPrincipal(backing: bigint, debt: bigint, liquid: bigint): bigint {
  const cap = (backing * MAX_DEBT_BPS) / BPS - debt;
  return cap < 0n ? 0n : cap < liquid ? cap : liquid;
}

export function extendFee(principal: bigint, hasCreator: boolean) {
  const fee = (principal * ORIGINATION_BPS) / BPS;
  const toTreasury = (principal * ORIG_TREASURY_BPS) / BPS;
  const toCreator = hasCreator ? (principal * ORIG_CREATOR_BPS) / BPS : 0n;
  return { fee, toTreasury, toCreator, toVault: fee - toTreasury - toCreator };
}

// ---------- Instruction builders ----------
const W = AccountRole.WRITABLE, R = AccountRole.READONLY, WS = AccountRole.WRITABLE_SIGNER, RS = AccountRole.READONLY_SIGNER;
const u16 = (n: number) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; };
const u64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const i64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, n, true); return b; };
const k = (a: Address) => enc.encode(a) as Uint8Array;
const ix = (accounts: [Address, AccountRole][], data: number[] | Uint8Array): Instruction => ({
  programAddress: FLOOR_PROGRAM,
  accounts: accounts.map(([address, role]) => ({ address, role })),
  data: Uint8Array.from(data),
});

export function initConfigIx(a: { admin: Address; config: Address; programData: Address; treasury: Address; maxBacking: bigint; launchAuthority: Address }) {
  return ix(
    [[a.admin, WS], [a.config, W], [SYSTEM_PROGRAM, R], [a.programData, R]],
    [0, ...k(a.treasury), ...u64(a.maxBacking), ...k(a.launchAuthority)],
  );
}
/** floorBps 0 = attach (permissionless). floorBps >= 2000 = launchpad: needs launchAuthority to sign and records creator. */
export function initVaultIx(a: {
  payer: Address; config: Address; vault: Address; mint: Address; tokenProgram: Address; floorBps: number;
  launchpad?: { launchAuthority: Address; creator: Address };
}) {
  const accounts: [Address, AccountRole][] = [[a.payer, WS], [a.config, R], [a.vault, W], [a.mint, R], [a.tokenProgram, R], [SYSTEM_PROGRAM, R]];
  if (a.launchpad) accounts.push([a.launchpad.launchAuthority, RS]);
  return ix(accounts, [1, ...u16(a.floorBps), ...(a.launchpad ? k(a.launchpad.creator) : [])]);
}
export function depositIx(a: { depositor: Address; config: Address; vault: Address; lamports: bigint }) {
  return ix([[a.depositor, WS], [a.config, R], [a.vault, W], [SYSTEM_PROGRAM, R]], [2, ...u64(a.lamports)]);
}
export function redeemIx(a: {
  holder: Address; holderToken: Address; mint: Address; vault: Address; config: Address; treasury: Address; tokenProgram: Address; amount: bigint;
}) {
  return ix(
    [[a.holder, WS], [a.holderToken, W], [a.mint, W], [a.vault, W], [a.config, R], [a.treasury, W], [a.tokenProgram, R]],
    [3, ...u64(a.amount)],
  );
}
export function borrowIx(a: {
  borrower: Address; borrowerToken: Address; escrow: Address; mint: Address; vault: Address; loan: Address;
  config: Address; treasury: Address; creator: Address; tokenProgram: Address; collateral: bigint; termSecs: bigint;
}) {
  return ix(
    [
      [a.borrower, WS], [a.borrowerToken, W], [a.escrow, W], [a.mint, R], [a.vault, W], [a.loan, W],
      [a.config, R], [a.treasury, W], [a.creator, W], [a.tokenProgram, R], [SYSTEM_PROGRAM, R],
    ],
    [4, ...u64(a.collateral), ...i64(a.termSecs)],
  );
}
export function repayIx(a: {
  borrower: Address; borrowerToken: Address; escrow: Address; mint: Address; vault: Address; loan: Address; tokenProgram: Address;
}) {
  return ix(
    [[a.borrower, WS], [a.borrowerToken, W], [a.escrow, W], [a.mint, R], [a.vault, W], [a.loan, W], [a.tokenProgram, R], [SYSTEM_PROGRAM, R]],
    [5],
  );
}
export function extendIx(a: { borrower: Address; vault: Address; loan: Address; config: Address; treasury: Address; creator: Address; termSecs: bigint }) {
  return ix(
    [[a.borrower, WS], [a.vault, W], [a.loan, W], [a.config, R], [a.treasury, W], [a.creator, W], [SYSTEM_PROGRAM, R]],
    [6, ...i64(a.termSecs)],
  );
}
export function settleIx(a: { caller: Address; vault: Address; loan: Address; escrow: Address; mint: Address; borrower: Address; tokenProgram: Address }) {
  return ix(
    [[a.caller, RS], [a.vault, W], [a.loan, W], [a.escrow, W], [a.mint, W], [a.borrower, W], [a.tokenProgram, R]],
    [7],
  );
}
export function setCreatorIx(a: { admin: Address; config: Address; vault: Address; creator: Address }) {
  return ix([[a.admin, RS], [a.config, R], [a.vault, W]], [8, ...k(a.creator)]);
}
export function setConfigIx(a: { admin: Address; config: Address; treasury: Address; maxBacking: bigint; paused: boolean; launchAuthority: Address }) {
  return ix([[a.admin, RS], [a.config, W]], [9, ...k(a.treasury), ...u64(a.maxBacking), a.paused ? 1 : 0, ...k(a.launchAuthority)]);
}
export function setAdminIx(a: { admin: Address; config: Address; newAdmin: Address }) {
  return ix([[a.admin, RS], [a.config, W]], [10, ...k(a.newAdmin)]);
}

/** Create-idempotent ATA instruction (ATA program, tag 1). Use for the vault escrow before borrowing. */
export function createAtaIdempotentIx(a: { payer: Address; ata: Address; owner: Address; mint: Address; tokenProgram: Address }): Instruction {
  return {
    programAddress: ATA_PROGRAM,
    accounts: [
      { address: a.payer, role: WS }, { address: a.ata, role: W }, { address: a.owner, role: R },
      { address: a.mint, role: R }, { address: SYSTEM_PROGRAM, role: R }, { address: a.tokenProgram, role: R },
    ],
    data: Uint8Array.from([1]),
  };
}

export * from "./client.ts";
export * from "./pool.ts";
