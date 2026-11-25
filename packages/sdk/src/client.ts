// High-level helpers: read a vault's live floor and build the full instruction list for each action.
// They take a plain account fetcher, so the same code runs against an RPC, LiteSVM, or a cache.
import { getBase64Encoder, type Address, type Instruction, type Rpc, type GetMultipleAccountsApi } from "@solana/kit";
import {
  FLOOR_PROGRAM, configPda, vaultPda, loanPda, ata, decodeConfig, decodeVault, decodeLoan, decodeMint,
  floorOf, decodeRent, RENT_SYSVAR, borrowQuote, redeemQuote, maxNewPrincipal, initVaultIx, depositIx, redeemIx, borrowIx, repayIx,
  extendIx, settleIx, createAtaIdempotentIx, type ConfigState, type VaultState, type LoanState, type MintInfo, type Floor, type RentParams,
} from "./index.ts";

export interface RawAccount { address: Address; lamports: bigint; owner: Address; data: Uint8Array }
export type Fetcher = (addresses: Address[]) => Promise<(RawAccount | null)[]>;

export function rpcFetcher(rpc: Rpc<GetMultipleAccountsApi>): Fetcher {
  const b64 = getBase64Encoder();
  return async (addresses) => {
    const { value } = await rpc.getMultipleAccounts(addresses, { encoding: "base64" }).send();
    return value.map((a, i) =>
      a ? { address: addresses[i], lamports: BigInt(a.lamports), owner: a.owner, data: b64.encode(a.data[0]) as Uint8Array } : null,
    );
  };
}

export interface VaultView {
  mint: Address; vaultAddress: Address; config: ConfigState; vault: VaultState; mintInfo: MintInfo; floor: Floor;
  vaultLamports: bigint; rent: RentParams;
}

export async function loadVault(fetch: Fetcher, mint: Address): Promise<VaultView | null> {
  const [config, vaultAddress] = [await configPda(), await vaultPda(mint)];
  const [c, v, m, r] = await fetch([config, vaultAddress, mint, RENT_SYSVAR]);
  if (!c || !v || !m || !r || v.owner !== FLOOR_PROGRAM) return null;
  const rent = decodeRent(r.data);
  const cfg = decodeConfig(c.data);
  const vault = decodeVault(v.data);
  const mintInfo = decodeMint(m.data);
  return {
    mint, vaultAddress, config: cfg, vault, mintInfo, vaultLamports: v.lamports, rent,
    floor: floorOf(v.lamports, vault.debt, mintInfo.supply, rent),
  };
}

export async function loadLoan(fetch: Fetcher, mint: Address, borrower: Address): Promise<LoanState | null> {
  const [l] = await fetch([await loanPda(await vaultPda(mint), borrower)]);
  return l && l.owner === FLOOR_PROGRAM ? decodeLoan(l.data) : null;
}

// ---------- Actions ----------
export async function attachIxs(a: {
  payer: Address; mint: Address; tokenProgram: Address; floorBps?: number;
  /** Launchpad vaults only: the launch authority signs and the creator is recorded. */
  launchpad?: { launchAuthority: Address; creator: Address };
}): Promise<Instruction[]> {
  const vault = await vaultPda(a.mint);
  return [
    initVaultIx({ payer: a.payer, config: await configPda(), vault, mint: a.mint, tokenProgram: a.tokenProgram, floorBps: a.floorBps ?? 0, launchpad: a.launchpad }),
    // Create the escrow up front so borrowers don't pay for it.
    createAtaIdempotentIx({ payer: a.payer, ata: await ata(vault, a.mint, a.tokenProgram), owner: vault, mint: a.mint, tokenProgram: a.tokenProgram }),
  ];
}

export async function backIxs(a: { depositor: Address; mint: Address; lamports: bigint }): Promise<Instruction[]> {
  return [depositIx({ depositor: a.depositor, config: await configPda(), vault: await vaultPda(a.mint), lamports: a.lamports })];
}

export async function redeemIxs(v: VaultView, a: { holder: Address; amount: bigint }) {
  const quote = redeemQuote(a.amount, v.floor.backing, v.floor.supply);
  const ixs = [
    redeemIx({
      holder: a.holder, holderToken: await ata(a.holder, v.mint, v.vault.tokenProgram), mint: v.mint, vault: v.vaultAddress,
      config: await configPda(), treasury: v.config.treasury, tokenProgram: v.vault.tokenProgram, amount: a.amount,
    }),
  ];
  return { ixs, quote };
}

export async function borrowIxs(v: VaultView, a: { borrower: Address; collateral: bigint; termSecs: bigint }) {
  const quote = borrowQuote(a.collateral, v.floor.backing, v.floor.supply, v.vault.creator !== null);
  const escrow = await ata(v.vaultAddress, v.mint, v.vault.tokenProgram);
  const ixs = [
    createAtaIdempotentIx({ payer: a.borrower, ata: escrow, owner: v.vaultAddress, mint: v.mint, tokenProgram: v.vault.tokenProgram }),
    borrowIx({
      borrower: a.borrower, borrowerToken: await ata(a.borrower, v.mint, v.vault.tokenProgram), escrow, mint: v.mint,
      vault: v.vaultAddress, loan: await loanPda(v.vaultAddress, a.borrower), config: await configPda(),
      treasury: v.config.treasury, creator: v.vault.creator ?? v.config.treasury, tokenProgram: v.vault.tokenProgram,
      collateral: a.collateral, termSecs: a.termSecs,
    }),
  ];
  return { ixs, quote, maxPrincipal: maxNewPrincipal(v.floor.backing, v.vault.debt, v.floor.liquid) };
}

export async function repayIxs(v: VaultView, a: { borrower: Address }): Promise<Instruction[]> {
  return [
    repayIx({
      borrower: a.borrower, borrowerToken: await ata(a.borrower, v.mint, v.vault.tokenProgram),
      escrow: await ata(v.vaultAddress, v.mint, v.vault.tokenProgram), mint: v.mint, vault: v.vaultAddress,
      loan: await loanPda(v.vaultAddress, a.borrower), tokenProgram: v.vault.tokenProgram,
    }),
  ];
}

export async function extendIxs(v: VaultView, a: { borrower: Address; termSecs: bigint }): Promise<Instruction[]> {
  return [
    extendIx({
      borrower: a.borrower, vault: v.vaultAddress, loan: await loanPda(v.vaultAddress, a.borrower), config: await configPda(),
      treasury: v.config.treasury, creator: v.vault.creator ?? v.config.treasury, termSecs: a.termSecs,
    }),
  ];
}

export async function settleIxs(v: VaultView, a: { caller: Address; borrower: Address }): Promise<Instruction[]> {
  return [
    settleIx({
      caller: a.caller, vault: v.vaultAddress, loan: await loanPda(v.vaultAddress, a.borrower),
      escrow: await ata(v.vaultAddress, v.mint, v.vault.tokenProgram), mint: v.mint, borrower: a.borrower,
      tokenProgram: v.vault.tokenProgram,
    }),
  ];
}

/** Human floor: SOL per whole token. */
export function floorPerToken(v: VaultView): number {
  return (v.floor.floor * 10 ** v.mintInfo.decimals) / 1e9;
}
