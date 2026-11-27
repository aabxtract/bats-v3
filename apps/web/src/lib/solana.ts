import { createSolanaRpc, getBase64Encoder, type Address } from "@solana/kit";
import * as B from "@bats/sdk";
import { RPC_URL, IS_DEVNET } from "./env";

export const rpc = createSolanaRpc(RPC_URL);
export const fetcher = B.rpcFetcher(rpc);

export const txUrl = (sig: string) => `https://solscan.io/tx/${sig}${IS_DEVNET ? "?cluster=devnet" : ""}`;
export const accountUrl = (a: string) => `https://solscan.io/account/${a}${IS_DEVNET ? "?cluster=devnet" : ""}`;

const b64enc = getBase64Encoder();
export const b64 = (s: string) => b64enc.encode(s) as Uint8Array;

export const LAMPORTS = 1_000_000_000;
/**
 * Plain decimal with `sig` significant digits and every zero written out: 1.828e-11 -> "0.00000000001828".
 * Never scientific notation. Numbers >= 1 get thousands separators.
 */
export function num(n: number, sig = 4): string {
  if (!Number.isFinite(n) || n === 0) return "0";
  const a = Math.abs(n);
  if (a >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: Math.max(0, sig - 1 - Math.floor(Math.log10(a))) });
  const decimals = Math.min(40, sig - 1 - Math.floor(Math.log10(a)));
  let s = a.toFixed(Math.min(100, decimals));
  if (s.includes("e")) s = a.toLocaleString("en-US", { maximumFractionDigits: 20, useGrouping: false });
  s = s.replace(/0+$/, "").replace(/\.$/, "");
  return (n < 0 ? "-" : "") + s;
}
/** Lamports as SOL: `digits` decimals normally, but tiny non-zero amounts keep their significant digits instead of showing 0. */
export function sol(l: bigint | number, digits = 4) {
  const n = Number(l) / LAMPORTS;
  if (n !== 0 && Math.abs(n) < 10 ** -digits) return num(n, 3);
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}
export function short(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}
/** "1.5" with 6 decimals -> 1500000n, without float rounding. */
export function parseUnits(s: string, decimals: number): bigint {
  const t = s.trim();
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return 0n;
  const [i, f = ""] = t.split(".");
  return BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}
export function formatUnits(n: bigint, decimals: number, digits = 4) {
  const x = Number(n) / 10 ** decimals;
  if (x !== 0 && Math.abs(x) < 10 ** -digits) return num(x, 3);
  return x.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export interface VaultListing { vault: Address; state: B.VaultState; lamports: bigint }

/** All vaults, straight from the program (the indexer replaces this at scale). */
export async function listVaults(): Promise<VaultListing[]> {
  const b64 = getBase64Encoder();
  const res = await rpc
    .getProgramAccounts(B.FLOOR_PROGRAM, { encoding: "base64", filters: [{ dataSize: BigInt(B.VAULT_LEN) }] })
    .send();
  return res.map((r) => ({
    vault: r.pubkey,
    lamports: BigInt(r.account.lamports),
    state: B.decodeVault(b64.encode(r.account.data[0]) as Uint8Array),
  }));
}

export async function tokenBalance(owner: Address, mint: Address, tokenProgram: Address): Promise<bigint> {
  const ata = await B.ata(owner, mint, tokenProgram);
  try {
    const { value } = await rpc.getTokenAccountBalance(ata).send();
    return BigInt(value.amount);
  } catch {
    return 0n;
  }
}

/** USD prices from Jupiter (mainnet only). Returns {} on devnet or on error. */
const SOL_MINT = "So11111111111111111111111111111111111111112";
export async function prices(mints: string[]): Promise<{ sol?: number; usd: Record<string, number> }> {
  if (IS_DEVNET || mints.length === 0) return { usd: {} };
  try {
    const ids = [SOL_MINT, ...mints].join(",");
    const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${ids}`);
    const j = (await r.json()) as Record<string, { usdPrice: number }>;
    const usd: Record<string, number> = {};
    for (const m of mints) if (j[m]) usd[m] = j[m].usdPrice;
    return { sol: j[SOL_MINT]?.usdPrice, usd };
  } catch {
    return { usd: {} };
  }
}

export interface TokenMeta { name?: string; symbol?: string; image?: string }
/** Name/symbol/logo via Helius DAS when the RPC supports it; otherwise empty. */
export async function tokenMeta(mint: string): Promise<TokenMeta> {
  try {
    const r = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAsset", params: { id: mint } }),
    });
    const j = await r.json();
    const c = j?.result?.content;
    return { name: c?.metadata?.name, symbol: c?.metadata?.symbol, image: c?.links?.image };
  } catch {
    return {};
  }
}
