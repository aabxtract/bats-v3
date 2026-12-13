// The Floor Guard engine: for each watched token, read the BATS vault (floor, lending capacity) from Solana and the
// market from CoinGecko, run the policy, then act. Paper mode simulates the wallet with real on-chain quotes; live
// mode signs real transactions with the agent's wallet. Every decision is appended to a JSONL log with its evidence.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ATTRIBUTION, Gecko } from "@bats/gecko";
import { BatsAgent, explorer, type Cluster } from "@bats/agent";
import { DEFAULTS, EXTEND_FEE, REDEEM_FEE, decide, type Decision, type Loan, type PolicyConfig } from "./policy.ts";
import { marketFor, type MarketDetail } from "./market.ts";

export interface Position {
  /** Token with a BATS floor on the cluster the guard runs on. */ mint: string;
  /**
   * Mainnet token whose CoinGecko market drives the decisions. Omit on mainnet (the market is the mint itself).
   * On devnet, BATS tokens have no market, so a paper run names a real long-tail token here as the market reference,
   * or "trending-dump" to follow the trending Solana token with the worst 24h move.
   */
  market?: string;
  label?: string;
  /** Paper mode: tokens the simulated wallet starts with. */ paperHoldings?: number;
}
export interface GuardConfig { positions: Position[]; policy?: Partial<PolicyConfig>; paperSol?: number; intervalSec?: number }

interface PaperPos { holdings: number; loan: Loan | null }
interface State {
  paper: { sol: number; positions: Record<string, PaperPos> };
  borrowPrice: Record<string, number>;
  /** "trending-dump" positions: which token was picked and when (kept while a loan is open). */
  marketPick?: Record<string, { address: string; symbol: string; at: number }>;
}
const STABLE_OR_SOL = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);

export interface LogEntry {
  at: string; mode: "paper" | "live"; cluster: Cluster; label: string; mint: string; market: string; absolute: boolean;
  decision: Decision; market_snapshot: Omit<MarketDetail, "candles"> | null; marketError?: string;
  result: { ok: boolean; signature?: string; explorer?: string; note?: string; error?: string };
  wallet: { sol: number; holdings: number; loan: Loan | null };
  source: typeof ATTRIBUTION;
}

export class Guard {
  readonly cfg: GuardConfig;
  readonly policy: PolicyConfig;
  private state: State;
  private statePath: string;
  readonly logPath: string;
  private cg: Gecko;
  private bats: BatsAgent;
  readonly cluster: Cluster;
  readonly live: boolean;
  readonly dataDir: string;

  constructor(cg: Gecko, bats: BatsAgent, cluster: Cluster, live: boolean, cfg: GuardConfig, dataDir: string) {
    this.cg = cg;
    this.bats = bats;
    this.cluster = cluster;
    this.live = live;
    this.dataDir = dataDir;
    this.cfg = cfg;
    this.policy = { ...DEFAULTS, ...cfg.policy };
    mkdirSync(dataDir, { recursive: true });
    this.statePath = join(dataDir, live ? "state-live.json" : "state-paper.json");
    this.logPath = join(dataDir, "guard-log.jsonl");
    this.state = existsSync(this.statePath)
      ? JSON.parse(readFileSync(this.statePath, "utf8"))
      : { paper: { sol: cfg.paperSol ?? 0.05, positions: {} }, borrowPrice: {} };
  }

  private save() {
    writeFileSync(this.statePath, JSON.stringify(this.state, null, 2));
  }

  /** One pass over every position. */
  async tick(): Promise<LogEntry[]> {
    const out: LogEntry[] = [];
    for (const p of this.cfg.positions) out.push(await this.tickOne(p));
    this.save();
    return out;
  }

  async tickOne(p: Position): Promise<LogEntry> {
    const now = Date.now();
    const label = p.label ?? p.mint.slice(0, 6);

    const tok = await this.bats.token(p.mint);
    const canLendSol = Math.max(tok.vaultCanLendSol, tok.pool?.availableSol ?? 0);
    const w = await this.wallet(p, tok.decimals, now);

    let market: MarketDetail | null = null;
    let marketError: string | undefined;
    let marketAddr = p.market ?? p.mint;
    try {
      if (marketAddr === "trending-dump") marketAddr = await this.pickTrendingDump(p.mint, !!w.loan, now);
      market = await marketFor(this.cg, marketAddr);
    } catch (e) { marketError = String((e as Error).message ?? e); }
    const absolute = marketAddr === p.mint;

    const loan = w.loan ? { ...w.loan, priceAtBorrowUsd: this.state.borrowPrice[p.mint] ?? w.loan.priceAtBorrowUsd } : null;
    const decision = decide({ market, floorSol: tok.floorPerTokenSol, absolute, holdings: w.holdings, walletSol: w.sol, loan, canLendSol, now }, this.policy);
    const result = await this.act(p, decision, market, tok.floorPerTokenSol, now);

    const { candles: _c, ...snap } = market ?? ({} as MarketDetail);
    const entry: LogEntry = {
      at: new Date(now).toISOString(), mode: this.live ? "live" : "paper", cluster: this.cluster, label, mint: p.mint, market: marketAddr, absolute,
      decision, market_snapshot: market ? (snap as Omit<MarketDetail, "candles">) : null, marketError, result,
      wallet: { sol: w.sol, holdings: w.holdings, loan }, source: ATTRIBUTION,
    };
    appendFileSync(this.logPath, JSON.stringify(entry) + "\n");
    return entry;
  }

  /**
   * Paper runs on devnet need a real market to react to. "trending-dump" follows the trending Solana token on CoinGecko
   * with the worst 24h move (enough liquidity to trust). The pick is kept while a loan is open, and refreshed every 6h otherwise.
   */
  private async pickTrendingDump(mint: string, loanOpen: boolean, now: number): Promise<string> {
    const picks = (this.state.marketPick ??= {});
    const cur = picks[mint];
    if (cur && (loanOpen || now - cur.at < 6 * 3_600_000)) return cur.address;
    const pools = await this.cg.trendingPools("24h");
    const best = pools
      .filter((x) => x.baseMint && !STABLE_OR_SOL.has(x.baseMint) && x.change24h !== null && (x.reserveUsd ?? 0) >= this.policy.minLiquidityUsd)
      .sort((a, b) => a.change24h! - b.change24h!)[0];
    if (!best) throw new Error("no trending Solana token with enough liquidity on CoinGecko right now");
    picks[mint] = { address: best.baseMint!, symbol: best.name.split(" / ")[0], at: now };
    return best.baseMint!;
  }

  /** The wallet as the policy sees it: real balances (live) or the simulated wallet (paper). */
  private async wallet(p: Position, decimals: number, now: number): Promise<{ sol: number; holdings: number; loan: Loan | null }> {
    if (this.live) {
      const [sol, holdings, loans] = await Promise.all([this.bats.solBalance(), this.bats.balance(p.mint), this.bats.loans()]);
      const l = loans.find((x) => x.mint === p.mint);
      const loan = l ? { collateral: Number(l.collateral) / 10 ** decimals, owedSol: l.owedSol, expiresAt: Date.parse(l.expiresAt) } : null;
      if (!l) delete this.state.borrowPrice[p.mint];
      return { sol, holdings, loan };
    }
    const pos = (this.state.paper.positions[p.mint] ??= { holdings: p.paperHoldings ?? 1_000_000, loan: null });
    if (pos.loan && pos.loan.expiresAt < now) {
      pos.loan = null; // the keeper settles expired loans: the collateral is burned, the SOL already received is kept
      delete this.state.borrowPrice[p.mint];
    }
    return { sol: this.state.paper.sol, holdings: pos.holdings, loan: pos.loan };
  }

  private async act(p: Position, d: Decision, m: MarketDetail | null, floorSol: number, now: number): Promise<LogEntry["result"]> {
    if (d.action === "hold" || d.action === "let_expire") return { ok: true, note: "no transaction" };
    try {
      if (this.live) {
        let r: { signature: string };
        if (d.action === "borrow") r = await this.bats.borrow({ mint: p.mint, amount: String(d.amount), days: d.days ?? this.policy.termDays });
        else if (d.action === "repay") r = await this.bats.repay({ mint: p.mint });
        else if (d.action === "extend") r = await this.bats.extend({ mint: p.mint, days: d.days ?? this.policy.termDays });
        else r = await this.bats.redeem({ mint: p.mint, amount: String(d.amount) });
        if (d.action === "borrow" && m) this.state.borrowPrice[p.mint] = m.priceUsd;
        if (d.action === "repay") delete this.state.borrowPrice[p.mint];
        return { ok: true, signature: r.signature, explorer: explorer(r.signature, this.cluster) };
      }
      // Paper: same numbers the program would use (loan quotes come from the live vault).
      const s = this.state.paper;
      const pos = s.positions[p.mint];
      if (d.action === "borrow") {
        const q = await this.bats.quote({ mint: p.mint, amount: String(d.amount) });
        if (!q.canFund) return { ok: false, error: `the ${q.source} can't fund ${q.principalSol} SOL` };
        s.sol += q.receivedSol;
        pos.holdings -= d.amount!;
        pos.loan = { collateral: d.amount!, owedSol: q.principalSol, expiresAt: now + (d.days ?? this.policy.termDays) * 86_400_000, priceAtBorrowUsd: m?.priceUsd };
        if (m) this.state.borrowPrice[p.mint] = m.priceUsd;
        return { ok: true, note: `paper: received ${q.receivedSol} SOL from the ${q.source}, owe ${q.principalSol} SOL` };
      }
      if (d.action === "repay" && pos.loan) {
        s.sol -= pos.loan.owedSol;
        pos.holdings += pos.loan.collateral;
        const note = `paper: repaid ${pos.loan.owedSol} SOL, ${pos.loan.collateral} tokens back`;
        pos.loan = null;
        delete this.state.borrowPrice[p.mint];
        return { ok: true, note };
      }
      if (d.action === "extend" && pos.loan) {
        const fee = pos.loan.owedSol * EXTEND_FEE;
        s.sol -= fee;
        pos.loan.expiresAt = now + (d.days ?? this.policy.termDays) * 86_400_000;
        return { ok: true, note: `paper: paid ${fee} SOL to extend` };
      }
      if (d.action === "redeem") {
        const got = d.amount! * floorSol * (1 - REDEEM_FEE);
        s.sol += got;
        pos.holdings -= d.amount!;
        return { ok: true, note: `paper: redeemed ${d.amount} tokens for ${got} SOL` };
      }
      return { ok: false, error: "nothing to act on" };
    } catch (e) {
      return { ok: false, error: String((e as Error).message ?? e) };
    }
  }
}

export function readLog(dataDir: string): LogEntry[] {
  const path = join(dataDir, "guard-log.jsonl");
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
