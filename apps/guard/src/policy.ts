// The Floor Guard's decision rules. Pure: same inputs, same decision. Every decision carries the numbers it used.
//
// The idea: a holder who needs SOL in a dump usually sells at the bottom. A BATS loan pays up to 90% of the token's floor
// value now, with no liquidation and no interest, and the holder keeps the upside. So the guard borrows instead of
// selling when CoinGecko shows a dump, repays when CoinGecko shows the price has recovered, and redeems at the floor
// when the market price falls below what the floor pays.

export type Action = "hold" | "borrow" | "repay" | "extend" | "redeem" | "let_expire";

export interface Market {
  priceUsd: number;
  /** Market price in SOL (priceUsd / SOL price). */ priceSol: number;
  solUsd: number;
  change1h: number | null;
  change24h: number | null;
  /** Realized volatility: stdev of hourly log returns, percent. */ volHourlyPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  /** When CoinGecko's data was fetched (ms). */ fetchedAt: number;
}

export interface Loan { collateral: number; owedSol: number; expiresAt: number; /** CoinGecko price when the guard borrowed. */ priceAtBorrowUsd?: number }

export interface PolicyInput {
  market: Market | null;
  /** SOL per whole token the floor pays (before the 2% redeem fee). */ floorSol: number;
  /**
   * True when `market` prices the same token as the floor (mainnet). False when the market is a reference token for a
   * devnet paper run: then only relative signals (moves, volatility, liquidity) are used, never price-vs-floor.
   */
  absolute: boolean;
  /** Whole tokens in the wallet, not locked. */ holdings: number;
  walletSol: number;
  loan: Loan | null;
  /** Most SOL the vault or pool can lend right now. */ canLendSol: number;
  now: number;
}

export interface PolicyConfig {
  /** Borrow when the 24h move is this bad or worse (percent, positive number). */ dumpPct24h: number;
  /** ...or when the 1h move is this bad or worse. */ dumpPct1h: number;
  /** Repay once the price is this much above where the guard borrowed (percent). */ recoverPct: number;
  /** Share of holdings to lock as collateral in one loan. */ borrowFraction: number;
  /** Never borrow more than this in one loan (SOL principal). */ maxLoanSol: number;
  /** Skip loans smaller than this (SOL principal): fees would dominate. */ minLoanSol: number;
  /** Don't act on a market thinner than this (USD liquidity). */ minLiquidityUsd: number;
  /** Don't act on data older than this (seconds). */ maxDataAgeSec: number;
  /** Deal with a loan this close to expiry (hours). */ expiryWindowHours: number;
  /** Loan length when borrowing (days, 1-30). */ termDays: number;
  /** Share of holdings to redeem when the market is under the floor. */ redeemFraction: number;
  /** SOL kept back for fees when repaying. */ feeBufferSol: number;
}

export const DEFAULTS: PolicyConfig = {
  dumpPct24h: 25, dumpPct1h: 12, recoverPct: 20, borrowFraction: 0.5, maxLoanSol: 0.5, minLoanSol: 0.0005,
  minLiquidityUsd: 10_000, maxDataAgeSec: 600, expiryWindowHours: 24, termDays: 7, redeemFraction: 0.25, feeBufferSol: 0.01,
};

// Program constants (programs/floor): 90% LTV, 2% origination, 2% redeem fee, 2% to extend.
export const LTV = 0.9, ORIGINATION = 0.02, REDEEM_FEE = 0.02, EXTEND_FEE = 0.02;

export interface Decision {
  action: Action;
  /** Whole tokens for borrow/redeem. */ amount?: number;
  /** Loan length for borrow/extend. */ days?: number;
  summary: string;
  reasons: string[];
  evidence: Record<string, number | string | boolean | null>;
}

const r = (x: number, d = 6) => Number(x.toPrecision(d));
const pct = (x: number | null) => (x === null ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`);

export function decide(i: PolicyInput, c: PolicyConfig = DEFAULTS): Decision {
  const m = i.market;
  const evidence: Decision["evidence"] = {
    floorSol: r(i.floorSol), holdings: r(i.holdings), walletSol: r(i.walletSol), canLendSol: r(i.canLendSol), absolute: i.absolute,
    priceUsd: m ? r(m.priceUsd) : null, priceSol: m ? r(m.priceSol) : null, solUsd: m ? r(m.solUsd) : null,
    change1h: m?.change1h ?? null, change24h: m?.change24h ?? null, volHourlyPct: m?.volHourlyPct ?? null,
    liquidityUsd: m?.liquidityUsd ?? null, volume24hUsd: m?.volume24hUsd ?? null,
    priceToFloor: m && i.absolute && i.floorSol > 0 ? r(m.priceSol / i.floorSol, 4) : null,
  };
  const out = (action: Action, summary: string, reasons: string[], extra: Partial<Decision> = {}): Decision =>
    ({ action, summary, reasons, evidence, ...extra });

  // 1. Is the market data good enough to act on?
  const problems: string[] = [];
  if (!m) problems.push("no CoinGecko market data for this token");
  else {
    const age = (i.now - m.fetchedAt) / 1000;
    if (age > c.maxDataAgeSec) problems.push(`CoinGecko data is ${Math.round(age)}s old (limit ${c.maxDataAgeSec}s)`);
    if (m.liquidityUsd !== null && m.liquidityUsd < c.minLiquidityUsd) problems.push(`liquidity $${Math.round(m.liquidityUsd)} is under $${c.minLiquidityUsd}`);
  }
  const reliable = problems.length === 0;

  // 2. An open loan comes first: expiry, then recovery.
  if (i.loan) {
    const L = i.loan;
    evidence.loanOwedSol = r(L.owedSol);
    evidence.loanCollateral = r(L.collateral);
    evidence.loanExpiresAt = new Date(L.expiresAt).toISOString();
    evidence.priceAtBorrowUsd = L.priceAtBorrowUsd ?? null;
    const hoursLeft = (L.expiresAt - i.now) / 3_600_000;
    evidence.loanHoursLeft = r(hoursLeft, 4);
    const canRepay = i.walletSol >= L.owedSol + c.feeBufferSol;

    if (hoursLeft <= c.expiryWindowHours) {
      // Collateral back is worth at least what the floor pays for it, which is always more than the debt
      // (debt was 90% of an older, lower-or-equal floor; redeem pays 98% of today's floor).
      const redeemValue = L.collateral * i.floorSol * (1 - REDEEM_FEE);
      const marketValue = m && i.absolute ? L.collateral * m.priceSol : 0;
      const keepValue = Math.max(redeemValue, marketValue);
      evidence.collateralValueSol = r(keepValue);
      if (canRepay) {
        return out("repay", `Loan expires in ${hoursLeft.toFixed(1)}h: repay ${r(L.owedSol)} SOL to get collateral worth ${r(keepValue)} SOL back`, [
          `the loan expires in ${hoursLeft.toFixed(1)} hours; unpaid, the collateral is burned`,
          `collateral is worth at least ${r(keepValue)} SOL (floor redeem value${marketValue > redeemValue ? " / CoinGecko market value" : ""}), more than the ${r(L.owedSol)} SOL owed`,
          `the wallet has ${r(i.walletSol)} SOL, enough to repay`,
        ]);
      }
      const fee = L.owedSol * EXTEND_FEE;
      evidence.extendFeeSol = r(fee);
      if (hoursLeft > 0 && keepValue - L.owedSol > fee) {
        return out("extend", `Loan expires in ${hoursLeft.toFixed(1)}h and the wallet can't repay: extend ${c.termDays} days for ${r(fee)} SOL`, [
          `the wallet has ${r(i.walletSol)} SOL, short of the ${r(L.owedSol)} SOL owed`,
          `keeping the collateral is worth ${r(keepValue - L.owedSol)} SOL above the debt, more than the ${r(fee)} SOL extension fee`,
        ], { days: c.termDays });
      }
      return out(hoursLeft > 0 ? "let_expire" : "hold", hoursLeft > 0 ? "Loan can't be repaid and isn't worth extending: let it expire" : "Loan has expired; the keeper will settle it", [
        hoursLeft > 0 ? `extending costs ${r(fee)} SOL, more than the ${r(Math.max(0, keepValue - L.owedSol))} SOL the collateral is worth above the debt` : "repay still works until someone settles the loan",
      ]);
    }

    if (reliable && m && L.priceAtBorrowUsd && canRepay) {
      const since = ((m.priceUsd - L.priceAtBorrowUsd) / L.priceAtBorrowUsd) * 100;
      evidence.changeSinceBorrow = r(since, 4);
      if (since >= c.recoverPct) {
        return out("repay", `Price recovered ${pct(since)} since the guard borrowed: repay and take the collateral back`, [
          `CoinGecko price $${r(m.priceUsd)} vs $${r(L.priceAtBorrowUsd)} when the guard borrowed (${pct(since)}, trigger +${c.recoverPct}%)`,
          `the wallet has ${r(i.walletSol)} SOL to repay ${r(L.owedSol)} SOL`,
        ]);
      }
    }
    return out("hold", "Loan open; nothing to do yet", [
      reliable ? `${hoursLeft.toFixed(1)}h until expiry; price change since borrow ${pct((evidence.changeSinceBorrow as number) ?? null)} (repay at +${c.recoverPct}%)` : `not acting on the market: ${problems.join("; ")}`,
      ...(canRepay ? [] : [`the wallet has ${r(i.walletSol)} SOL, short of the ${r(L.owedSol)} SOL owed`]),
    ]);
  }

  if (!reliable || !m) return out("hold", "Holding: market data isn't reliable enough to act on", problems);
  if (i.holdings <= 0) return out("hold", "Nothing to protect: the wallet holds none of this token", ["holdings are 0"]);

  // 3. Market under the floor: redeeming pays more than selling.
  const redeemPerToken = i.floorSol * (1 - REDEEM_FEE);
  if (i.absolute && m.priceSol < redeemPerToken) {
    const amount = Math.floor(i.holdings * c.redeemFraction);
    if (amount > 0) {
      return out("redeem", `Market is ${pct(((m.priceSol - redeemPerToken) / redeemPerToken) * 100)} under the floor: redeem ${amount} tokens at the floor`, [
        `CoinGecko price ${r(m.priceSol)} SOL per token is below the ${r(redeemPerToken)} SOL the floor pays after its 2% fee`,
        `redeeming ${amount} tokens pays ${r(amount * redeemPerToken)} SOL vs about ${r(amount * m.priceSol)} SOL selling at market`,
      ], { amount });
    }
  }

  // 4. A dump: borrow instead of selling.
  const dumped24 = m.change24h !== null && m.change24h <= -c.dumpPct24h;
  const dumped1 = m.change1h !== null && m.change1h <= -c.dumpPct1h;
  if (dumped24 || dumped1) {
    const perToken = i.floorSol * LTV;
    const cap = Math.min(c.maxLoanSol, i.canLendSol);
    let amount = Math.floor(i.holdings * c.borrowFraction);
    if (perToken > 0 && amount * perToken > cap) amount = Math.floor(cap / perToken + 1e-9); // epsilon: 0.09 / 0.00009 is 999.999…
    const principal = amount * perToken;
    evidence.borrowPrincipalSol = r(principal);
    evidence.borrowReceivedSol = r(principal * (1 - ORIGINATION));
    if (amount > 0 && principal >= c.minLoanSol) {
      const sell = i.absolute ? amount * m.priceSol : null;
      evidence.sellNowSol = sell === null ? null : r(sell);
      return out("borrow", `CoinGecko shows a dump (${dumped1 ? `1h ${pct(m.change1h)}` : `24h ${pct(m.change24h)}`}): borrow against ${amount} tokens instead of selling`, [
        `CoinGecko price moves: 1h ${pct(m.change1h)}, 24h ${pct(m.change24h)} (triggers -${c.dumpPct1h}% / -${c.dumpPct24h}%)`,
        `borrowing pays ${r(principal * (1 - ORIGINATION))} SOL now with no liquidation and no interest, and keeps all upside on the ${amount} tokens`,
        ...(sell !== null ? [`selling them at the CoinGecko price would get about ${r(sell)} SOL and give up the rebound`] : []),
        ...(m.volHourlyPct !== null ? [`hourly volatility is ${m.volHourlyPct.toFixed(2)}%: a rebound is plausible, so keeping the tokens has value`] : []),
      ], { amount, days: c.termDays });
    }
    return out("hold", "Dump detected, but a loan would be too small or the lender is out of SOL", [
      `principal would be ${r(principal)} SOL (minimum ${c.minLoanSol}; lender can fund ${r(i.canLendSol)}; agent cap ${c.maxLoanSol})`,
    ]);
  }

  return out("hold", "Market is calm: holding", [
    `CoinGecko price moves: 1h ${pct(m.change1h)}, 24h ${pct(m.change24h)} (borrow triggers -${c.dumpPct1h}% / -${c.dumpPct24h}%)`,
    ...(i.absolute ? [`price is ${r(m.priceSol / i.floorSol, 4)}x the floor`] : []),
  ]);
}
