// Next inlines NEXT_PUBLIC_* at build time, so each must be read by its literal name.
function need(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}
export const RPC_URL = need("NEXT_PUBLIC_RPC_URL", process.env.NEXT_PUBLIC_RPC_URL);
export const CHAIN = need("NEXT_PUBLIC_CHAIN", process.env.NEXT_PUBLIC_CHAIN) as `solana:${string}`;
export const IS_DEVNET = CHAIN === "solana:devnet";

/** Lending pools need the pool-enabled floor program on-chain. Flip after the program upgrade lands on this cluster. */
export const POOLS_LIVE = false;
