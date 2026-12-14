// A static HTML page of the guard's decisions: latest call per token, and every decision with the CoinGecko numbers it
// used. Self-contained (no scripts, no external assets), so it can be opened locally or hosted anywhere.
import { ATTRIBUTION } from "@bats/gecko";
import type { LogEntry } from "./guard.ts";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const num = (x: unknown, d = 4) =>
  typeof x !== "number" || !Number.isFinite(x) ? "n/a"
    : x !== 0 && Math.abs(x) < 1e-6 ? x.toExponential(2)
    : Number(x.toPrecision(d)).toLocaleString("en-US", { maximumFractionDigits: 12 });
const pct = (x: unknown) => (typeof x === "number" ? `${x >= 0 ? "+" : ""}${x.toFixed(1)}%` : "n/a");
const usd = (x: unknown) => (typeof x === "number" ? `$${x >= 1000 ? Math.round(x).toLocaleString("en-US") : num(x)}` : "n/a");

function spark(points: number[]): string {
  if (points.length < 2) return "";
  const w = 160, h = 36, min = Math.min(...points), max = Math.max(...points), span = max - min || 1;
  const d = points.map((p, i) => `${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((p - min) / span) * (h - 4) - 2).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-label="CoinGecko price over the logged checks"><polyline points="${d}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
}

export function renderReport(log: LogEntry[]): string {
  const byMint = new Map<string, LogEntry[]>();
  for (const e of log) byMint.set(e.mint, [...(byMint.get(e.mint) ?? []), e]);
  const acts = log.filter((e) => e.decision.action !== "hold").length;

  const cards = [...byMint.values()].map((es) => {
    const e = es[es.length - 1];
    const m = e.market_snapshot;
    const prices = es.map((x) => x.market_snapshot?.priceUsd).filter((x): x is number => typeof x === "number");
    return `<section class="card">
      <header><h2>${esc(e.label)}</h2><span class="pill ${esc(e.decision.action)}">${esc(e.decision.action.replace("_", " "))}</span></header>
      <p class="summary">${esc(e.decision.summary)}</p>
      <div class="grid">
        <div><span>CoinGecko price</span><b>${m ? `${usd(m.priceUsd)}` : "n/a"}</b></div>
        <div><span>1h / 24h</span><b>${m ? `${pct(m.change1h)} / ${pct(m.change24h)}` : "n/a"}</b></div>
        <div><span>Liquidity</span><b>${usd(m?.liquidityUsd)}</b></div>
        <div><span>BATS floor</span><b>${num(e.decision.evidence.floorSol)} SOL</b></div>
        <div><span>Wallet</span><b>${num(e.wallet.sol)} SOL · ${num(e.wallet.holdings)} tokens</b></div>
        <div><span>Loan</span><b>${e.wallet.loan ? `${num(e.wallet.loan.owedSol)} SOL owed` : "none"}</b></div>
      </div>
      ${spark(prices)}
      <p class="meta">${e.absolute ? "Market: this token on CoinGecko" : `Market reference (paper run): <code>${esc(e.market)}</code>`} · ${esc(e.mode)} on ${esc(e.cluster)} · <a href="${esc(ATTRIBUTION.url)}">${esc(ATTRIBUTION.text)}</a></p>
    </section>`;
  }).join("\n");

  const rows = [...log].reverse().slice(0, 200).map((e) => {
    const m = e.market_snapshot;
    const res = e.result.explorer ? `<a href="${esc(e.result.explorer)}">tx</a>` : esc(e.result.ok ? (e.result.note ?? "") : `failed: ${e.result.error}`);
    return `<tr>
      <td>${esc(e.at.replace("T", " ").slice(0, 19))}</td><td>${esc(e.label)}</td>
      <td><span class="pill ${esc(e.decision.action)}">${esc(e.decision.action.replace("_", " "))}</span></td>
      <td>${m ? `${usd(m.priceUsd)}<br><small>1h ${pct(m.change1h)} · 24h ${pct(m.change24h)}</small>` : esc(e.marketError ?? "n/a")}</td>
      <td><details><summary>${esc(e.decision.summary)}</summary><ul>${e.decision.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></details></td>
      <td>${res}</td>
    </tr>`;
  }).join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>BATS Floor Guard</title>
<style>
  :root { --bg:#f7f7f5; --fg:#16181d; --muted:#626873; --card:#fff; --line:#e3e3df; --accent:#5b3fd6;
          --borrow:#b45309; --repay:#047857; --redeem:#1d4ed8; --extend:#7c3aed; --hold:#626873; }
  @media (prefers-color-scheme: dark) { :root { --bg:#111317; --fg:#ecedf0; --muted:#9aa0aa; --card:#191c22; --line:#2a2e36; --accent:#a493ff;
          --borrow:#f59e0b; --repay:#34d399; --redeem:#60a5fa; --extend:#c4b5fd; --hold:#9aa0aa; } }
  * { box-sizing:border-box } body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, sans-serif }
  main { max-width:1080px; margin:0 auto; padding:32px 16px 64px } h1 { margin:0 0 4px; font-size:28px }
  .lede { color:var(--muted); margin:0 0 24px; max-width:720px } a { color:var(--accent) }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:16px; margin-bottom:32px }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px }
  .card header { display:flex; justify-content:space-between; align-items:center; gap:8px } .card h2 { margin:0; font-size:18px }
  .summary { margin:8px 0 12px } .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px 16px }
  .grid span { display:block; color:var(--muted); font-size:12px } .grid b { font-weight:600; font-variant-numeric:tabular-nums }
  .spark { color:var(--accent); margin-top:12px; max-width:100% } .meta { color:var(--muted); font-size:12px; margin:8px 0 0 }
  .pill { display:inline-block; padding:2px 10px; border-radius:99px; font-size:12px; font-weight:600; text-transform:uppercase; border:1px solid currentColor; white-space:nowrap }
  .borrow { color:var(--borrow) } .repay { color:var(--repay) } .redeem { color:var(--redeem) } .extend { color:var(--extend) } .hold, .let_expire { color:var(--hold) }
  .table { overflow-x:auto; background:var(--card); border:1px solid var(--line); border-radius:12px }
  table { width:100%; border-collapse:collapse; font-size:14px } th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--line); vertical-align:top }
  th { color:var(--muted); font-weight:500; font-size:12px } td small { color:var(--muted) } summary { cursor:pointer } ul { margin:6px 0 0; padding-left:18px; color:var(--muted) }
  footer { margin-top:24px; color:var(--muted); font-size:13px }
</style></head>
<body><main>
  <h1>BATS Floor Guard</h1>
  <p class="lede">An agent that doesn't panic-sell. When CoinGecko shows a token dumping, it borrows SOL against the token's BATS floor (no liquidation, no interest) instead of selling, repays when the price recovers, and redeems at the floor when the market drops below it. ${log.length} check${log.length === 1 ? "" : "s"} logged, ${acts} action${acts === 1 ? "" : "s"}.</p>
  <div class="cards">${cards || "<p>No decisions logged yet. Run <code>pnpm guard watch --once</code>.</p>"}</div>
  <h2>Every decision</h2>
  <div class="table"><table><thead><tr><th>Time (UTC)</th><th>Token</th><th>Action</th><th>CoinGecko market</th><th>Why</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>
  <footer>Market and on-chain data: <a href="${esc(ATTRIBUTION.url)}">${esc(ATTRIBUTION.text)}</a>. Floors, loans and quotes: the BATS program on Solana. Generated ${esc(new Date().toISOString())}.</footer>
</main></body></html>`;
}
