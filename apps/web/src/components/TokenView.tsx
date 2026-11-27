"use client";
import { TokenAvatar } from "./TokenAvatar";
import { use, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { address, isAddress, type Address, type Instruction } from "@solana/kit";
import { useSelectedWalletAccount } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import * as B from "@bats/sdk";
import {
  accountUrl, fetcher, formatUnits, num, parseUnits, prices, short, sol, tokenBalance, tokenMeta, txUrl, type TokenMeta,
} from "@/lib/solana";
import { useSend } from "./useSend";
import { TradeForm } from "./TradeForm";
import { LendForm } from "./LendForm";
import { PrivacyBar, PrivacyProvider, RawSendButton, usePrivacy } from "./Privacy";
import { IS_DEVNET } from "@/lib/env";
import { computeUnitLimitIx, quoteSolToUsdc, quoteUsdcForSol, swapInstructions, usdc, type JupQuote } from "@/lib/jupiter";
import { STOCKS, quoteSolToStock, quoteStockForSol, shares } from "@/lib/stocks";
import { FloorChart } from "./FloorChart";
import { Activity, LoanBadge, ShareButton } from "./TokenExtras";

type Tab = "trade" | "borrow" | "lend" | "redeem" | "back";

interface State {
  view: B.VaultView | null;
  mintOwner: Address | null;
  mintInfo: B.MintInfo | null;
  t22Exts: number[];
  meta: TokenMeta;
  priceUsd?: number;
  solUsd?: number;
}

function t22Extensions(d: Uint8Array): number[] {
  if (d.length <= 166) return [];
  const out: number[] = [];
  let i = 166;
  while (i + 4 <= d.length) {
    const t = d[i] | (d[i + 1] << 8);
    const l = d[i + 2] | (d[i + 3] << 8);
    if (t === 0) break;
    out.push(t);
    i += 4 + l;
  }
  return out;
}

export function TokenView({ params }: { params: Promise<{ mint: string }> }) {
  const { mint: raw } = use(params);
  if (!isAddress(raw)) return <p className="pt-10 text-danger">That isn&apos;t a valid mint address.</p>;
  return <TokenInner mint={address(raw)} />;
}

function TokenInner({ mint }: { mint: Address }) {
  const [s, setS] = useState<State | null>(null);
  const [err, setErr] = useState<string>();
  const [account] = useSelectedWalletAccount();

  const load = useCallback(async () => {
    const [[m], view, meta, px] = await Promise.all([fetcher([mint]), B.loadVault(fetcher, mint), tokenMeta(mint), prices([mint])]);
    setS({
      view,
      mintOwner: m?.owner ?? null,
      mintInfo: m ? B.decodeMint(m.data) : null,
      t22Exts: m ? t22Extensions(m.data) : [],
      meta,
      priceUsd: px.usd[mint],
      solUsd: px.sol,
    });
  }, [mint]);

  useEffect(() => {
    load().catch((e) => setErr(String(e?.message ?? e)));
  }, [load]);

  if (err) return <p className="pt-10 text-danger">{err}</p>;
  if (!s) return <p className="pt-10 text-subtle">Loading…</p>;
  if (!s.mintInfo || !s.mintOwner) return <p className="pt-10 text-danger">No token mint at {mint}.</p>;

  const title = s.meta.symbol ? `$${s.meta.symbol}` : short(mint);
  return (
    <div className="space-y-10 pt-10 md:pt-14">
      <div className="flex flex-wrap items-center gap-5">
        <TokenAvatar image={s.meta.image} symbol={s.meta.symbol} mint={mint} size={76} />
        <div className="min-w-0 flex-1">
          <h1 className="display text-[clamp(32px,4vw,48px)]">{title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-subtle">
            {s.meta.name && <span className="text-muted">{s.meta.name}</span>}
            <a href={accountUrl(mint)} target="_blank" className="hover:text-fg">{short(mint)} ↗</a>
          </div>
        </div>
        <ShareButton title={title} />
      </div>

      {s.view ? (
        <Vault s={s as State & { view: B.VaultView }} account={account} reload={load} />
      ) : (
        <Attach s={s} mint={mint} account={account} reload={load} />
      )}
    </div>
  );
}

// ---------------- Attach ----------------
function Attach({ s, mint, account, reload }: { s: State; mint: Address; account?: UiWalletAccount; reload: () => Promise<void> }) {
  const tp = s.mintOwner!;
  const problems: string[] = [];
  if (tp !== B.TOKEN_PROGRAM && tp !== B.TOKEN_2022_PROGRAM) problems.push("Not an SPL Token or Token-2022 mint.");
  if (s.mintInfo!.mintAuthority) problems.push("Mint authority is still live: supply could be inflated.");
  if (s.mintInfo!.freezeAuthority) problems.push("Freeze authority is still live: escrowed collateral could be frozen.");
  const bad = s.t22Exts.filter((t) => t !== 18 && t !== 19);
  if (bad.length) problems.push(`Token-2022 extensions not allowed (${bad.join(", ")}): only metadata is.`);
  return (
    <div className="card max-w-xl space-y-4">
      <h2 className="text-xl font-medium">No floor yet</h2>
      {problems.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-danger">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      ) : (
        <>
          <p className="text-muted">
            Anyone can attach a floor vault to this token. It costs only rent, and the token keeps trading on its normal pools.
          </p>
          {account ? (
            <SendButton account={account} label="Attach a floor" build={() => B.attachIxs({ payer: address(account.address), mint, tokenProgram: tp })} onDone={reload} />
          ) : (
            <p className="text-sm text-subtle">Connect a wallet to attach.</p>
          )}
        </>
      )}
    </div>
  );
}

// ---------------- Vault ----------------
function Vault({ s, account, reload }: { s: State & { view: B.VaultView }; account?: UiWalletAccount; reload: () => Promise<void> }) {
  const v = s.view;
  const dec = v.mintInfo.decimals;
  const floorPerToken = B.floorPerToken(v);
  const ratio = s.priceUsd && s.solUsd ? (floorPerToken * s.solUsd) / s.priceUsd : undefined;
  const maxLoan = B.maxNewPrincipal(v.floor.backing, v.vault.debt, v.floor.liquid);
  const sp = useSearchParams();
  const want = sp.get("action");
  const [tab, setTab] = useState<Tab>(want === "redeem" || want === "borrow" || want === "back" || want === "lend" ? want : "trade");
  const [pv, setPv] = useState<B.PoolView | null>(null);
  useEffect(() => { B.loadPool(fetcher, v).then(setPv).catch(() => setPv(null)); }, [v]);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_440px]">
      <div className="min-w-0 space-y-8">
        <div className="card card-glow p-7 md:p-9">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tag tag-blue">Floor</span>
            <span className="text-sm text-muted">the price you can always cash out at, in SOL. It only goes up.</span>
          </div>
          <div className="mt-5 break-all text-[clamp(34px,5vw,60px)] font-medium leading-none tracking-[-0.04em] num">
            {num(floorPerToken)} <span className="text-[0.45em] text-subtle">SOL per token</span>
          </div>
          {ratio !== undefined ? (
            <p className="mt-4 text-muted">That&apos;s <b className="font-medium text-blue">{num(ratio * 100, 3)}%</b> of the market price, guaranteed.</p>
          ) : (
            <p className="mt-4 text-sm text-subtle">No market price yet (devnet or unlisted), so no floor-to-price ratio.</p>
          )}
        </div>
        <FloorChart mint={v.mint} />
        <Activity mint={v.mint} />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <Stat label="Floor per token" value={`${num(floorPerToken)} SOL`} />
          <Stat label="Backing" value={`${sol(v.floor.backing)} SOL`} />
          <Stat label="On loan" value={`${sol(v.vault.debt)} SOL`} />
          <Stat label="Liquid" value={`${sol(v.floor.liquid)} SOL`} />
          <Stat label="Supply" value={formatUnits(v.floor.supply, dec, 0)} />
          <Stat label="Can still lend" value={`${sol(maxLoan)} SOL`} />
        </div>
        <div className="card grid gap-2 text-sm text-muted">
          <Row k="Vault" v={<a className="font-mono hover:text-blue" href={accountUrl(v.vaultAddress)} target="_blank">{short(v.vaultAddress)}</a>} />
          <Row k="Creator" v={v.vault.creator ? <span className="font-mono">{short(v.vault.creator)}</span> : "none (fee share stays in the vault)"} />
          <Row k="Type" v={v.vault.floorBps ? `Launchpad · ${v.vault.floorBps / 100}% of fees to floor` : "Attached"} />
          <Row k="Token program" v={v.vault.tokenProgram === B.TOKEN_2022_PROGRAM ? "Token-2022" : "SPL Token"} />
          {v.config.maxBacking > 0n && <Row k="Backing cap" v={`${sol(v.config.maxBacking)} SOL (launch safety cap)`} />}
          {v.config.paused && <Row k="Status" v={<span className="text-orange">Paused: redeem and repay still work</span>} />}
        </div>
      </div>

      <MaybePrivacy account={account}>
      <div className="space-y-5 lg:sticky lg:top-24">
        <div className="card space-y-5 p-5 shadow-[0_24px_60px_-30px_rgb(40_35_55/0.35)] md:p-6">
          <div className="grid grid-cols-5 gap-1 rounded-full bg-frame p-1">
            {(["trade", "borrow", "lend", "redeem", "back"] as Tab[]).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`rounded-full py-2.5 text-sm font-medium capitalize transition-colors ${tab === t ? "bg-white text-fg shadow-sm" : "text-muted hover:text-fg"}`}>
                {t}
              </button>
            ))}
          </div>
          {!account ? (
            <p className="py-6 text-center text-sm text-subtle">Connect a wallet to {tab}.</p>
          ) : tab === "trade" ? (
            <TradeForm v={v} account={account} reload={reload} />
          ) : tab === "lend" ? (
            <LendForm v={v} pv={pv} account={account} reload={reload} />
          ) : tab === "back" ? (
            <BackForm v={v} account={account} reload={reload} />
          ) : tab === "redeem" ? (
            <RedeemForm v={v} account={account} reload={reload} />
          ) : (
            <BorrowForm v={v} pv={pv} account={account} reload={reload} maxLoan={maxLoan} />
          )}
          {account && <PrivacyBar />}
        </div>
        {account && <LoanPanel v={v} account={account} reload={reload} kind="vault" />}
        {account && <LoanPanel v={v} account={account} reload={reload} kind="pool" />}
      </div>
      </MaybePrivacy>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-5">
      <div className="label">{label}</div>
      <div className="mt-2 truncate text-xl font-medium tracking-[-0.02em] num" title={value}>{value}</div>
    </div>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span>{k}</span>
      <span className="text-right text-fg">{v}</span>
    </div>
  );
}

// ---------------- Forms ----------------
/** Instructions plus optional lookup tables (needed when a Jupiter swap rides along). */
interface BuiltTx { ixs: Instruction[]; lookupTables?: Record<Address, Address[]> }

export function SendButton({
  account, label, build, onDone, disabled,
}: { account: UiWalletAccount; label: string; build: () => Promise<Instruction[] | BuiltTx>; onDone: () => Promise<void>; disabled?: boolean }) {
  const send = useSend(account);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string }>();
  return (
    <div className="space-y-2">
      <button
        className="btn"
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setMsg(undefined);
          try {
            const built = await build();
            const sig = Array.isArray(built) ? await send(built) : await send(built.ixs, { lookupTables: built.lookupTables });
            setMsg({ ok: true, text: "Confirmed", sig });
            await new Promise((r) => setTimeout(r, 1500));
            await onDone();
          } catch (e) {
            setMsg({ ok: false, text: String((e as Error)?.message ?? e).slice(0, 200) });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Confirm in wallet…" : label}
      </button>
      {msg && (
        <p className={`text-xs ${msg.ok ? "text-blue" : "text-danger"}`}>
          {msg.text} {msg.sig && <a className="underline" href={txUrl(msg.sig)} target="_blank">view tx</a>}
        </p>
      )}
    </div>
  );
}

function useTokenBalance(v: B.VaultView, owner: string, nonce: unknown) {
  const [b, setB] = useState<bigint>();
  useEffect(() => {
    tokenBalance(address(owner), v.mint, v.vault.tokenProgram).then(setB);
  }, [owner, v.mint, v.vault.tokenProgram, nonce]);
  return b;
}

function BackForm({ v, account, reload }: { v: B.VaultView; account: UiWalletAccount; reload: () => Promise<void> }) {
  const priv = usePrivacy();
  const prefill = useSearchParams().get("amount");
  const [amt, setAmt] = useState(prefill && /^\d*\.?\d+$/.test(prefill) ? prefill : "");
  const lamports = parseUnits(amt, 9);
  const newFloor = v.floor.supply > 0n ? (Number(v.floor.backing + lamports) / Number(v.floor.supply)) * 10 ** v.mintInfo.decimals / 1e9 : 0;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Give SOL to this token&apos;s floor. It can never be withdrawn: it raises the cash-out price for every holder, you included. Backing is a contribution, not a loan, so it earns no yield. To earn from loans, use <a href="/lend" className="text-fg underline decoration-line underline-offset-4">Lend</a>.</p>
      <input className="input" placeholder="0.0 SOL" value={amt} onChange={(e) => setAmt(e.target.value)} />
      {lamports > 0n && <p className="text-xs text-subtle">New floor ≈ {num(newFloor)} SOL per token</p>}
      {priv?.on && priv.session ? (
        <>
          <p className="text-xs text-orange">Private: the SOL comes from your private balance, so the backing can&apos;t be traced to your wallet. The amount arriving is public.</p>
          <RawSendButton account={account} label="Back privately" disabled={lamports === 0n || (priv.balance !== null && lamports > priv.balance)}
            onDone={async (sig) => { await priv.refreshBalance(sig); await reload(); }}
            build={() => priv.session!.backTx(v.vaultAddress, lamports)} />
        </>
      ) : (
        <SendButton account={account} label="Back with SOL" disabled={lamports === 0n} onDone={reload}
          build={() => B.backIxs({ depositor: address(account.address), mint: v.mint, lamports })} />
      )}
    </div>
  );
}

function RedeemForm({ v, account, reload }: { v: B.VaultView; account: UiWalletAccount; reload: () => Promise<void> }) {
  const [amt, setAmt] = useState("");
  const [nonce, setNonce] = useState(0);
  const bal = useTokenBalance(v, account.address, nonce);
  const dec = v.mintInfo.decimals;
  const amount = parseUnits(amt, dec);
  const q = amount > 0n ? B.redeemQuote(amount, v.floor.backing, v.floor.supply) : null;
  const tooMuch = bal !== undefined && amount > bal;
  const illiquid = q && q.toHolder + q.toTreasury > v.floor.liquid;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Burn tokens for SOL at the floor, minus 2%. 1.5% stays in the vault and raises the floor.</p>
      <div className="flex items-center justify-between text-xs text-subtle">
        <span>Balance: {bal === undefined ? "…" : formatUnits(bal, dec)}</span>
        {bal ? <button className="underline" onClick={() => setAmt(formatUnits(bal, dec, dec).replace(/,/g, ""))}>max</button> : null}
      </div>
      <input className="input" placeholder="0 tokens" value={amt} onChange={(e) => setAmt(e.target.value)} />
      {q && <p className="text-sm">You receive <span className="font-mono text-blue">{sol(q.toHolder, 9)} SOL</span></p>}
      {illiquid && <p className="text-xs text-orange">Not enough liquid SOL in the vault right now (some is on loan).</p>}
      <SendButton account={account} label="Redeem" disabled={!q || q.toHolder === 0n || tooMuch || !!illiquid}
        onDone={async () => { setNonce((n) => n + 1); await reload(); }}
        build={async () => (await B.redeemIxs(v, { holder: address(account.address), amount })).ixs} />
    </div>
  );
}

type Source = "vault" | "pool";

function BorrowForm({ v, pv, account, reload, maxLoan }: { v: B.VaultView; pv: B.PoolView | null; account: UiWalletAccount; reload: () => Promise<void>; maxLoan: bigint }) {
  const [amt, setAmt] = useState("");
  const poolMax = pv ? B.poolMaxPrincipal(pv) : 0n;
  const [sourceRaw, setSource] = useState<Source | null>(null);
  const [days, setDays] = useState(7);
  const [nonce, setNonce] = useState(0);
  const bal = useTokenBalance(v, account.address, nonce);
  const dec = v.mintInfo.decimals;
  const collateral = parseUnits(amt, dec);
  const q = collateral > 0n ? B.borrowQuote(collateral, v.floor.backing, v.floor.supply, v.vault.creator !== null) : null;
  // Default to the pool when it can fund the loan (lenders earn on it), otherwise the vault.
  const source: Source = sourceRaw ?? (q && pv?.state && q.principal <= poolMax ? "pool" : "vault");
  const limit = source === "pool" ? poolMax : maxLoan;
  const overCap = q && q.principal > limit;
  const build = (collateral: bigint, termSecs: bigint) =>
    source === "pool" && pv
      ? B.poolBorrowIxs(v, pv, { borrower: address(account.address), collateral, termSecs })
      : B.borrowIxs(v, { borrower: address(account.address), collateral, termSecs });
  const priv = usePrivacy();
  const isPrivate = !!(priv?.on && priv.session);
  const [payoutRaw, setPayout] = useState<Payout>("SOL");
  const payout: Payout = isPrivate ? "SOL" : payoutRaw;
  const asUsdc = payout === "USDC";
  const [stockMint, setStockMint] = useState(STOCKS[0].mint);
  const stock = STOCKS.find((x) => x.mint === stockMint)!;
  const toStock = useCallback((a: bigint) => quoteSolToStock(stockMint, a), [stockMint]);
  const wantSwap = payout !== "SOL" && q && q.toBorrower > 0n ? q.toBorrower : null;
  const jq = useJupQuote(wantSwap, payout === "STOCK" ? toStock : quoteSolToUsdc);
  const out = (raw: string) => (payout === "STOCK" ? `${shares(raw)} ${stock.symbol}` : `${usdc(raw)} USDC`);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Lock tokens, get up to 90% of their floor value. No interest, no liquidation. Repay any time to unlock.</p>
      <div className="flex items-center justify-between text-xs text-subtle">
        <span>Balance: {bal === undefined ? "…" : formatUnits(bal, dec)}</span>
        {bal ? <button className="underline" onClick={() => setAmt(formatUnits(bal, dec, dec).replace(/,/g, ""))}>max</button> : null}
      </div>
      <input className="input" placeholder="0 tokens as collateral" value={amt} onChange={(e) => setAmt(e.target.value)} />
      <div>
        <div className="flex justify-between text-xs text-subtle"><span>Term</span><span>{days} day{days > 1 ? "s" : ""}</span></div>
        <input type="range" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-full accent-[#1f5bff]" />
      </div>
      {q && (
        <div className="space-y-1 bg-soft p-3 rounded-xl text-sm">
          <div className="flex justify-between"><span className="text-subtle">Loan</span><span className="font-mono">{sol(q.principal, 9)} SOL</span></div>
          <div className="flex justify-between"><span className="text-subtle">Fee (2%)</span><span className="font-mono">−{sol(q.principal - q.toBorrower, 9)}</span></div>
          <div className="flex justify-between"><span>You receive</span><span className="font-mono text-blue">
            {payout !== "SOL" ? (jq.quote ? `≈ ${out(jq.quote.outAmount)}` : jq.error ? "no route" : "quoting…") : `${sol(q.toBorrower, 9)} SOL`}
          </span></div>
          {payout !== "SOL" && jq.quote && <div className="flex justify-between text-xs text-subtle"><span>At least ({asUsdc ? "0.5" : "1"}% slippage)</span><span className="font-mono">{out(jq.quote.otherAmountThreshold)}</span></div>}
          <div className="flex justify-between text-xs text-subtle"><span>Repay to unlock</span><span className="font-mono">{sol(q.principal, 9)} SOL</span></div>
        </div>
      )}
      {pv?.state && (
        <div className="space-y-1.5">
          <div className="label">Borrow from</div>
          <div className="grid grid-cols-2 gap-1 rounded-full bg-frame p-1 text-sm">
            {(["pool", "vault"] as Source[]).map((x) => (
              <button key={x} type="button" onClick={() => setSource(x)}
                className={`rounded-full py-2 font-medium ${source === x ? "bg-white text-fg shadow-sm" : "text-muted hover:text-fg"}`}>
                {x === "pool" ? `Lending pool · ${sol(poolMax, 3)}` : `Vault · ${sol(maxLoan, 3)}`}
              </button>
            ))}
          </div>
          <p className="text-xs text-subtle">Same terms either way. Pool loans pay part of the fee to the pool&apos;s lenders.</p>
        </div>
      )}
      {overCap && (
        <p className="text-xs text-orange">
          {source === "pool"
            ? `The lending pool can lend at most ${sol(poolMax)} SOL right now.`
            : `This vault can lend at most ${sol(maxLoan)} SOL right now (debt is capped at 50% of backing).`}
        </p>
      )}
      {isPrivate ? (
        <p className="text-xs text-orange">Private: the SOL lands in your private balance in the same transaction. The loan itself (wallet, collateral, amount) stays public.</p>
      ) : (
        <ReceiveToggle payout={payout} setPayout={setPayout} stockMint={stockMint} setStockMint={setStockMint} />
      )}
      <p className="text-xs text-subtle">
        {payout === "USDC"
          ? "The loan is still owed in SOL. If SOL rises before you repay, repaying costs more USDC."
          : payout === "STOCK"
            ? `The loan is still owed in SOL: if ${stock.name} falls against SOL, repaying from it costs more shares. xStocks are issued by Backed, aren't available to US persons or in some countries, and can't go to a private balance.`
            : "If the loan expires unpaid, the collateral is burned and you keep the SOL."}
      </p>
      {isPrivate ? (
        <RawSendButton account={account} label="Borrow privately" disabled={!q || q.principal === 0n || !!overCap || (bal !== undefined && collateral > bal)}
          onDone={async (sig) => { setNonce((n) => n + 1); await priv!.refreshBalance(sig); await reload(); }}
          build={async () => {
            const { ixs, quote } = await build(collateral, BigInt(days * 86_400));
            // The floor only rises, so the payout is never below the quote: depositing the quote can't overdraw.
            return priv!.session!.borrowTx(ixs, quote.toBorrower);
          }} />
      ) : (
      <SendButton account={account} label={payout === "USDC" ? "Borrow as USDC" : payout === "STOCK" ? `Borrow as ${stock.symbol}` : "Borrow"} disabled={!q || q.principal === 0n || !!overCap || (bal !== undefined && collateral > bal) || (payout !== "SOL" && !jq.quote)}
        onDone={async () => { setNonce((n) => n + 1); await reload(); }}
        build={async () => {
          const { ixs, quote } = await build(collateral, BigInt(days * 86_400));
          if (payout === "SOL") return ixs;
          // Fresh quote for exactly what the borrow pays out (the floor only rises, so the payout is never less).
          const fresh = payout === "STOCK" ? await quoteSolToStock(stockMint, quote.toBorrower) : await quoteSolToUsdc(quote.toBorrower);
          const swap = await swapInstructions(fresh, account.address);
          return { ixs: [computeUnitLimitIx(swap.computeUnits + 150_000), ...ixs, ...swap.instructions], lookupTables: swap.lookupTables };
        }} />
      )}
    </div>
  );
}

function LoanPanel({ v, account, reload, kind }: { v: B.VaultView; account: UiWalletAccount; reload: () => Promise<void>; kind: Source }) {
  const [loan, setLoan] = useState<B.LoanState | null | undefined>();
  const [days, setDays] = useState(7);
  const me = address(account.address);
  const refresh = useCallback(async () => {
    setLoan(kind === "pool" ? await B.loadPoolLoan(fetcher, v.mint, me) : await B.loadLoan(fetcher, v.mint, me));
  }, [v.mint, me, kind]);
  const repay = () => (kind === "pool" ? B.poolRepayIxs(v, { borrower: me }) : B.repayIxs(v, { borrower: me }));
  useEffect(() => { refresh(); }, [refresh, v]);
  if (!loan) return null;
  const now = Date.now() / 1000;
  const expired = Number(loan.expiresAt) < now;
  const fee = B.extendFee(loan.principal, v.vault.creator !== null).fee;
  const done = async () => { await reload(); await refresh(); };
  return (
    <div className="card card-glow space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">{kind === "pool" ? "Your pool loan" : "Your loan"}</h3>
        <LoanBadge expiresAt={Number(loan.expiresAt)} />
      </div>
      <div className="space-y-1 text-sm">
        <Row k="Collateral" v={<span className="font-mono">{formatUnits(loan.collateral, v.mintInfo.decimals)}</span>} />
        <Row k="Owed" v={<span className="font-mono">{sol(loan.principal, 9)} SOL</span>} />
        <Row k={expired ? "Expired" : "Expires"} v={<span className={expired ? "text-orange" : ""}>{new Date(Number(loan.expiresAt) * 1000).toLocaleString()}</span>} />
      </div>
      {expired && <p className="text-xs text-orange">Expired: you can still repay until a keeper settles it.</p>}
      <SendButton account={account} label={`Repay ${sol(loan.principal)} SOL`} onDone={done} build={repay} />
      {!IS_DEVNET && <RepayWithUsdc account={account} principal={loan.principal} done={done} repay={repay} />}
      {!IS_DEVNET && <RepayWithStock account={account} principal={loan.principal} done={done} repay={repay} />}
      {!expired && (
        <div className="space-y-2 border-t border-line pt-4">
          <div className="flex justify-between text-xs text-subtle"><span>Extend to {days} days from now</span><span>fee {sol(fee, 6)} SOL</span></div>
          <input type="range" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-full accent-[#1f5bff]" />
          <SendButton account={account} label="Extend" onDone={done}
            build={() => kind === "pool"
              ? B.poolExtendIxs(v, { borrower: me, termSecs: BigInt(days * 86_400) })
              : B.extendIxs(v, { borrower: me, termSecs: BigInt(days * 86_400) })} />
        </div>
      )}
    </div>
  );
}

/** Live Jupiter quote for `amount` (null = off), refreshed when the amount changes. */
function useJupQuote(amount: bigint | null, fetchQuote: (a: bigint) => Promise<JupQuote>) {
  const [state, setState] = useState<{ quote?: JupQuote; error?: string }>({});
  useEffect(() => {
    if (amount === null) { setState({}); return; }
    let live = true;
    setState({});
    const t = setTimeout(() => {
      fetchQuote(amount).then((quote) => live && setState({ quote })).catch((e) => live && setState({ error: String(e?.message ?? e) }));
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [amount, fetchQuote]);
  return state;
}

type Payout = "SOL" | "USDC" | "STOCK";

function ReceiveToggle({ payout, setPayout, stockMint, setStockMint }: {
  payout: Payout; setPayout: (p: Payout) => void; stockMint: string; setStockMint: (m: string) => void;
}) {
  const opt = (p: Payout, label: string) => (
    <button type="button" disabled={IS_DEVNET && p !== "SOL"} onClick={() => setPayout(p)}
      className={`rounded-full py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${payout === p ? "bg-white text-fg shadow-sm" : "text-muted hover:text-fg"}`}>
      {label}
    </button>
  );
  return (
    <div className="space-y-2">
      <div className="label">Receive as</div>
      <div className="grid grid-cols-3 gap-1 rounded-full bg-frame p-1 text-sm">
        {opt("SOL", "SOL")}{opt("USDC", "USDC")}{opt("STOCK", "Stocks")}
      </div>
      {payout === "STOCK" && (
        <div className="flex flex-wrap gap-1.5">
          {STOCKS.map((x) => (
            <button key={x.mint} type="button" onClick={() => setStockMint(x.mint)} title={x.name}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${stockMint === x.mint ? "border-fg bg-fg text-white" : "border-line bg-white text-muted hover:text-fg"}`}>
              {x.symbol}
            </button>
          ))}
        </div>
      )}
      {IS_DEVNET && <p className="text-xs text-subtle">USDC and stock payouts swap through Jupiter, which only runs on mainnet.</p>}
    </div>
  );
}

/** Repay from a tokenized stock: sell enough shares (ExactIn, sized so the minimum covers the debt), then repay. Mainnet only. */
function RepayWithStock({ account, principal, done, repay }: { account: UiWalletAccount; principal: bigint; done: () => Promise<void>; repay: () => Promise<Instruction[]> }) {
  const [mint, setMint] = useState(STOCKS[0].mint);
  const stock = STOCKS.find((x) => x.mint === mint)!;
  const fetchQ = useCallback((a: bigint) => quoteStockForSol(mint, a), [mint]);
  const jq = useJupQuote(principal, fetchQ);
  return (
    <div className="space-y-2">
      <select className="input py-2 font-sans text-sm" value={mint} onChange={(e) => setMint(e.target.value)} aria-label="Stock to repay with">
        {STOCKS.map((x) => <option key={x.mint} value={x.mint}>{x.symbol} · {x.name}</option>)}
      </select>
      <SendButton
        account={account}
        label={jq.quote ? `Repay with ≈ ${shares(jq.quote.inAmount)} ${stock.symbol}` : jq.error ? `No ${stock.symbol} route` : `Quoting ${stock.symbol}…`}
        disabled={!jq.quote}
        onDone={done}
        build={async () => {
          const swap = await swapInstructions(await quoteStockForSol(mint, principal), account.address);
          return { ixs: [computeUnitLimitIx(swap.computeUnits + 150_000), ...swap.instructions, ...(await repay())], lookupTables: swap.lookupTables };
        }}
      />
    </div>
  );
}

/** Repay from USDC: Jupiter buys exactly the SOL owed (ExactOut), then the BATS repay, in one transaction. Mainnet only. */
function RepayWithUsdc({ account, principal, done, repay }: { account: UiWalletAccount; principal: bigint; done: () => Promise<void>; repay: () => Promise<Instruction[]> }) {
  const jq = useJupQuote(principal, quoteUsdcForSol);
  return (
    <SendButton
      account={account}
      label={jq.quote ? `Repay with ≈ ${usdc(jq.quote.inAmount)} USDC` : jq.error ? "No USDC route" : "Quoting USDC…"}
      disabled={!jq.quote}
      onDone={done}
      build={async () => {
        const swap = await swapInstructions(await quoteUsdcForSol(principal), account.address);
        return { ixs: [computeUnitLimitIx(swap.computeUnits + 150_000), ...swap.instructions, ...(await repay())], lookupTables: swap.lookupTables };
      }}
    />
  );
}

/** Privacy context only when a wallet is connected (its hooks need the account). */
function MaybePrivacy({ account, children }: { account?: UiWalletAccount; children: React.ReactNode }) {
  return account ? <PrivacyProvider account={account}>{children}</PrivacyProvider> : <>{children}</>;
}
