// Tokenized stocks (xStocks, issued by Backed) as a way to receive a BATS loan or repay one. Mainnet only.
// Mints are the Jupiter-verified xStocks (Token-2022, 8 decimals). The loan itself is always owed in SOL.
//
// Not private: xStocks use Token-2022 extensions (permanent delegate, pausable, transfer hook, scaled UI amount) that
// Helius Privacy Rings rejects (UnsupportedToken2022Extension, 7039; checked on devnet with an identical mint).
import { SOL_MINT, quoteExactIn, type JupQuote } from "./jupiter";

export interface Stock { symbol: string; name: string; mint: string }
export const STOCK_DECIMALS = 8;

export const STOCKS: Stock[] = [
  { symbol: "NVDAx", name: "NVIDIA", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
  { symbol: "SPYx", name: "S&P 500", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" },
  { symbol: "TSLAx", name: "Tesla", mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB" },
  { symbol: "QQQx", name: "Nasdaq 100", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ" },
  { symbol: "AAPLx", name: "Apple", mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp" },
  { symbol: "MSFTx", name: "Microsoft", mint: "XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX" },
  { symbol: "GOOGLx", name: "Alphabet", mint: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN" },
  { symbol: "METAx", name: "Meta", mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu" },
  { symbol: "AMZNx", name: "Amazon", mint: "Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg" },
  { symbol: "COINx", name: "Coinbase", mint: "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu" },
  { symbol: "CRCLx", name: "Circle", mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1" },
  { symbol: "HOODx", name: "Robinhood", mint: "XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg" },
];

const SLIPPAGE_BPS = 100; // 1%: stock pools are thinner than SOL/USDC

/** SOL -> stock for exactly `lamports` (borrow proceeds). */
export const quoteSolToStock = (mint: string, lamports: bigint) => quoteExactIn(SOL_MINT, mint, lamports, SLIPPAGE_BPS);

/**
 * Stock -> at least `lamports` of SOL (to repay). Jupiter has no ExactOut routes for xStocks, so this sizes an ExactIn
 * sale whose guaranteed minimum (`otherAmountThreshold`) covers the debt; any extra SOL stays in the wallet.
 */
export async function quoteStockForSol(mint: string, lamports: bigint): Promise<JupQuote> {
  // Price probe: sell 1 share-unit's worth to learn the rate, then size up with headroom.
  let amountIn = 10n ** BigInt(STOCK_DECIMALS) / 100n; // 0.01 share
  for (let i = 0; i < 4; i++) {
    const q = await quoteExactIn(mint, SOL_MINT, amountIn, SLIPPAGE_BPS);
    const min = BigInt(q.otherAmountThreshold);
    if (i > 0 && min >= lamports) return q;
    if (min === 0n) throw new Error("No stock route");
    // Scale to the debt, plus 1.5% headroom for slippage and price impact.
    amountIn = (amountIn * lamports * 1015n) / (min * 1000n) + 1n;
  }
  throw new Error("Couldn't size a stock sale that covers the loan");
}

export const shares = (raw: string | bigint) =>
  (Number(raw) / 10 ** STOCK_DECIMALS).toLocaleString(undefined, { maximumFractionDigits: 4 });
