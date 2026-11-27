// Jupiter swaps, composed into the same transaction as a BATS borrow or repay (mainnet only: Jupiter has no devnet).
// The floor and the loan stay in SOL; only what the user receives (borrow) or pays with (repay) is in USDC.
import { AccountRole, address, type Address, type Instruction } from "@solana/kit";

const API = "https://lite-api.jup.ag/swap/v1";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;
const SLIPPAGE_BPS = 50; // 0.5%

export interface JupQuote {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  priceImpactPct?: string;
  swapMode: "ExactIn" | "ExactOut";
  [k: string]: unknown;
}

/** Any pair, exact input (e.g. SOL -> a meme token on the Trade tab). */
export async function quoteExactIn(inputMint: string, outputMint: string, amount: bigint, slippageBps = SLIPPAGE_BPS): Promise<JupQuote> {
  return quote(inputMint, outputMint, amount, "ExactIn", slippageBps);
}

/** SOL -> USDC for exactly `lamports` (borrow proceeds). */
export async function quoteSolToUsdc(lamports: bigint): Promise<JupQuote> {
  return quote(SOL_MINT, USDC_MINT, lamports, "ExactIn");
}
/** USDC -> exactly `lamports` of SOL (to repay a loan from USDC). */
export async function quoteUsdcForSol(lamports: bigint): Promise<JupQuote> {
  return quote(USDC_MINT, SOL_MINT, lamports, "ExactOut");
}

async function quote(inputMint: string, outputMint: string, amount: bigint, swapMode: "ExactIn" | "ExactOut", slippageBps = SLIPPAGE_BPS): Promise<JupQuote> {
  const q = new URLSearchParams({ inputMint, outputMint, amount: amount.toString(), slippageBps: String(slippageBps), swapMode });
  const r = await fetch(`${API}/quote?${q}`);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`Jupiter quote failed: ${j.error ?? r.status}`);
  return j as JupQuote;
}

interface JupIx { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string }
export interface JupSwap {
  /** Setup (ATAs, wrap), swap, cleanup (unwrap), in order. Compute-budget instructions are left out: we set our own. */
  instructions: Instruction[];
  lookupTables: Record<Address, Address[]>;
  computeUnits: number;
}

function toKit(ix: JupIx): Instruction {
  return {
    programAddress: address(ix.programId),
    accounts: ix.accounts.map((a) => ({
      address: address(a.pubkey),
      role: a.isSigner ? (a.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : a.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY,
    })),
    data: Uint8Array.from(atob(ix.data), (c) => c.charCodeAt(0)),
  };
}

export async function swapInstructions(quote: JupQuote, user: string): Promise<JupSwap> {
  const r = await fetch(`${API}/swap-instructions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: user, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
  });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`Jupiter swap failed: ${j.error ?? r.status}`);
  const ixs: JupIx[] = [...(j.setupInstructions ?? []), j.swapInstruction, ...(j.cleanupInstruction ? [j.cleanupInstruction] : [])];
  const lookupTables: Record<Address, Address[]> = {};
  for (const [alt, addrs] of Object.entries((j.addressesByLookupTableAddress ?? {}) as Record<string, string[]>)) {
    lookupTables[address(alt)] = addrs.map((a) => address(a));
  }
  return { instructions: ixs.map(toKit), lookupTables, computeUnits: Number(j.computeUnitLimit ?? 300_000) };
}

/** ComputeBudget SetComputeUnitLimit. */
export function computeUnitLimitIx(units: number): Instruction {
  const data = new Uint8Array(5);
  data[0] = 2;
  new DataView(data.buffer).setUint32(1, Math.min(1_400_000, units), true);
  return { programAddress: address("ComputeBudget111111111111111111111111111111"), accounts: [], data };
}

export const usdc = (raw: string | bigint) => (Number(raw) / 10 ** USDC_DECIMALS).toLocaleString(undefined, { maximumFractionDigits: 2 });
