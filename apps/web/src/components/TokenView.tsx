"use client";
import { use, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { address, isAddress, type Address } from "@solana/kit";
import { useSelectedWalletAccount } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import * as B from "@bats/sdk";
import {
  accountUrl, fetcher, formatUnits, parseUnits, prices, short, sol, tokenBalance, tokenMeta, txUrl, type TokenMeta,
} from "@/lib/solana";
import { useSend } from "./useSend";
import { FloorChart } from "./FloorChart";
import { Activity, LoanBadge, ShareButton } from "./TokenExtras";

type Tab = "back" | "redeem" | "borrow";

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
  if (!isAddress(raw)) return <p className="pt-10 text-red-400">That isn&apos;t a valid mint address.</p>;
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

  if (err) return <p className="pt-10 text-red-400">{err}</p>;
  if (!s) return <p className="pt-10 text-neutral-500">Loading…</p>;
  if (!s.mintInfo || !s.mintOwner) return <p className="pt-10 text-red-400">No token mint at {mint}.</p>;

  const title = s.meta.symbol ? `$${s.meta.symbol}` : short(mint);
  return (
    <div className="space-y-8 pt-8">
      <div className="flex items-center gap-4">
        {s.meta.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.meta.image} alt="" className="h-14 w-14 rounded-full" />
        ) : (
          <div className="h-14 w-14 rounded-full bg-white/10" />
        )}
        <div>
          <h1 className="text-3xl font-black">{title}</h1>
          <a href={accountUrl(mint)} target="_blank" className="font-mono text-xs text-neutral-500 hover:text-white">{mint}</a>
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
      <h2 className="text-xl font-bold">No floor yet</h2>
      {problems.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-red-300">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      ) : (
        <>
          <p className="text-neutral-400">
            Anyone can attach a floor vault to this token. It costs only rent, and the token keeps trading on its normal pools.
          </p>
          {account ? (
            <SendButton account={account} label="Attach a floor" build={() => B.attachIxs({ payer: address(account.address), mint, tokenProgram: tp })} onDone={reload} />
          ) : (
            <p className="text-sm text-neutral-500">Connect a wallet to attach.</p>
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
  const [tab, setTab] = useState<Tab>(want === "redeem" || want === "borrow" ? want : "back");

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <div className="space-y-6">
        <div className="card">
          <div className="label">Floor / price</div>
          <div className="mt-1 font-mono text-6xl font-black text-lime-300">{ratio !== undefined ? `${(ratio * 100).toFixed(2)}%` : "—"}</div>
          <p className="mt-2 text-sm text-neutral-500">
            {ratio !== undefined
              ? "Share of the market price you can always redeem for in SOL. It only goes up."
              : "No market price available (devnet or unlisted)."}
          </p>
        </div>
        <FloorChart mint={v.mint} />
        <Activity mint={v.mint} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Floor per token" value={`${floorPerToken.toPrecision(4)} SOL`} />
          <Stat label="Backing" value={`${sol(v.floor.backing)} SOL`} />
          <Stat label="On loan" value={`${sol(v.vault.debt)} SOL`} />
          <Stat label="Liquid" value={`${sol(v.floor.liquid)} SOL`} />
          <Stat label="Supply" value={formatUnits(v.floor.supply, dec, 0)} />
          <Stat label="Can still lend" value={`${sol(maxLoan)} SOL`} />
        </div>
        <div className="card grid gap-2 text-sm text-neutral-400">
          <Row k="Vault" v={<a className="font-mono hover:text-white" href={accountUrl(v.vaultAddress)} target="_blank">{short(v.vaultAddress)}</a>} />
          <Row k="Creator" v={v.vault.creator ? <span className="font-mono">{short(v.vault.creator)}</span> : "none (fee share stays in the vault)"} />
          <Row k="Type" v={v.vault.floorBps ? `Launchpad · ${v.vault.floorBps / 100}% of fees to floor` : "Attached"} />
          <Row k="Token program" v={v.vault.tokenProgram === B.TOKEN_2022_PROGRAM ? "Token-2022" : "SPL Token"} />
          {v.config.maxBacking > 0n && <Row k="Backing cap" v={`${sol(v.config.maxBacking)} SOL (launch safety cap)`} />}
          {v.config.paused && <Row k="Status" v={<span className="text-amber-400">Paused: redeem and repay still work</span>} />}
        </div>
      </div>

      <div className="space-y-4">
        <div className="card space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/40 p-1 text-sm">
            {(["back", "redeem", "borrow"] as Tab[]).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`rounded-lg py-2 capitalize ${tab === t ? "bg-white/10 font-semibold" : "text-neutral-500"}`}>
                {t}
              </button>
            ))}
          </div>
          {!account ? (
            <p className="py-6 text-center text-sm text-neutral-500">Connect a wallet to {tab}.</p>
          ) : tab === "back" ? (
            <BackForm v={v} account={account} reload={reload} />
          ) : tab === "redeem" ? (
            <RedeemForm v={v} account={account} reload={reload} />
          ) : (
            <BorrowForm v={v} account={account} reload={reload} maxLoan={maxLoan} />
          )}
          <label className="flex items-center gap-2 text-xs text-neutral-500" title="Private loans, backing and redeems via Helius rings are coming next.">
            <input type="checkbox" disabled /> Private (coming soon)
          </label>
        </div>
        {account && <LoanPanel v={v} account={account} reload={reload} />}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <div className="label">{label}</div>
      <div className="mt-1 truncate font-mono text-lg">{value}</div>
    </div>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span>{k}</span>
      <span className="text-right text-neutral-200">{v}</span>
    </div>
  );
}

// ---------------- Forms ----------------
function SendButton({
  account, label, build, onDone, disabled,
}: { account: UiWalletAccount; label: string; build: () => Promise<Parameters<ReturnType<typeof useSend>>[0]>; onDone: () => Promise<void>; disabled?: boolean }) {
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
            const sig = await send(await build());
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
        <p className={`text-xs ${msg.ok ? "text-lime-300" : "text-red-400"}`}>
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
  const prefill = useSearchParams().get("amount");
  const [amt, setAmt] = useState(prefill && /^\d*\.?\d+$/.test(prefill) ? prefill : "");
  const lamports = parseUnits(amt, 9);
  const newFloor = v.floor.supply > 0n ? (Number(v.floor.backing + lamports) / Number(v.floor.supply)) * 10 ** v.mintInfo.decimals / 1e9 : 0;
  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-400">Send SOL to the vault. It can never be withdrawn — it only raises the floor for every holder.</p>
      <input className="input" placeholder="0.0 SOL" value={amt} onChange={(e) => setAmt(e.target.value)} />
      {lamports > 0n && <p className="text-xs text-neutral-500">New floor ≈ {newFloor.toPrecision(4)} SOL per token</p>}
      <SendButton account={account} label="Back with SOL" disabled={lamports === 0n} onDone={reload}
        build={() => B.backIxs({ depositor: address(account.address), mint: v.mint, lamports })} />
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
      <p className="text-sm text-neutral-400">Burn tokens for SOL at the floor, minus 2%. 1.5% stays in the vault and raises the floor.</p>
      <div className="flex items-center justify-between text-xs text-neutral-500">
        <span>Balance: {bal === undefined ? "…" : formatUnits(bal, dec)}</span>
        {bal ? <button className="underline" onClick={() => setAmt(formatUnits(bal, dec, dec).replace(/,/g, ""))}>max</button> : null}
      </div>
      <input className="input" placeholder="0 tokens" value={amt} onChange={(e) => setAmt(e.target.value)} />
      {q && <p className="text-sm">You receive <span className="font-mono text-lime-300">{sol(q.toHolder, 9)} SOL</span></p>}
      {illiquid && <p className="text-xs text-amber-400">Not enough liquid SOL in the vault right now (some is on loan).</p>}
      <SendButton account={account} label="Redeem" disabled={!q || q.toHolder === 0n || tooMuch || !!illiquid}
        onDone={async () => { setNonce((n) => n + 1); await reload(); }}
        build={async () => (await B.redeemIxs(v, { holder: address(account.address), amount })).ixs} />
    </div>
  );
}

function BorrowForm({ v, account, reload, maxLoan }: { v: B.VaultView; account: UiWalletAccount; reload: () => Promise<void>; maxLoan: bigint }) {
  const [amt, setAmt] = useState("");
  const [days, setDays] = useState(7);
  const [nonce, setNonce] = useState(0);
  const bal = useTokenBalance(v, account.address, nonce);
  const dec = v.mintInfo.decimals;
  const collateral = parseUnits(amt, dec);
  const q = collateral > 0n ? B.borrowQuote(collateral, v.floor.backing, v.floor.supply, v.vault.creator !== null) : null;
  const overCap = q && q.principal > maxLoan;
  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-400">Lock tokens, get up to 90% of their floor value. No interest, no liquidation. Repay any time to unlock.</p>
      <div className="flex items-center justify-between text-xs text-neutral-500">
        <span>Balance: {bal === undefined ? "…" : formatUnits(bal, dec)}</span>
        {bal ? <button className="underline" onClick={() => setAmt(formatUnits(bal, dec, dec).replace(/,/g, ""))}>max</button> : null}
      </div>
      <input className="input" placeholder="0 tokens as collateral" value={amt} onChange={(e) => setAmt(e.target.value)} />
      <div>
        <div className="flex justify-between text-xs text-neutral-500"><span>Term</span><span>{days} day{days > 1 ? "s" : ""}</span></div>
        <input type="range" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-full accent-lime-300" />
      </div>
      {q && (
        <div className="space-y-1 rounded-xl bg-black/30 p-3 text-sm">
          <div className="flex justify-between"><span className="text-neutral-500">Loan</span><span className="font-mono">{sol(q.principal, 9)} SOL</span></div>
          <div className="flex justify-between"><span className="text-neutral-500">Fee (2%)</span><span className="font-mono">−{sol(q.principal - q.toBorrower, 9)}</span></div>
          <div className="flex justify-between"><span>You receive</span><span className="font-mono text-lime-300">{sol(q.toBorrower, 9)} SOL</span></div>
          <div className="flex justify-between text-xs text-neutral-500"><span>Repay to unlock</span><span className="font-mono">{sol(q.principal, 9)} SOL</span></div>
        </div>
      )}
      {overCap && <p className="text-xs text-amber-400">This vault can lend at most {sol(maxLoan)} SOL right now (debt is capped at 50% of backing).</p>}
      <p className="text-xs text-neutral-500">If the loan expires unpaid, the collateral is burned and you keep the SOL.</p>
      <SendButton account={account} label="Borrow" disabled={!q || q.principal === 0n || !!overCap || (bal !== undefined && collateral > bal)}
        onDone={async () => { setNonce((n) => n + 1); await reload(); }}
        build={async () => (await B.borrowIxs(v, { borrower: address(account.address), collateral, termSecs: BigInt(days * 86_400) })).ixs} />
    </div>
  );
}

function LoanPanel({ v, account, reload }: { v: B.VaultView; account: UiWalletAccount; reload: () => Promise<void> }) {
  const [loan, setLoan] = useState<B.LoanState | null | undefined>();
  const [days, setDays] = useState(7);
  const refresh = useCallback(async () => {
    setLoan(await B.loadLoan(fetcher, v.mint, address(account.address)));
  }, [v.mint, account.address]);
  useEffect(() => { refresh(); }, [refresh, v]);
  if (!loan) return null;
  const now = Date.now() / 1000;
  const expired = Number(loan.expiresAt) < now;
  const fee = B.extendFee(loan.principal, v.vault.creator !== null).fee;
  const done = async () => { await reload(); await refresh(); };
  return (
    <div className="card space-y-4 border-lime-300/30">
      <div className="flex items-center justify-between">
        <h3 className="font-bold">Your loan</h3>
        <LoanBadge expiresAt={Number(loan.expiresAt)} />
      </div>
      <div className="space-y-1 text-sm">
        <Row k="Collateral" v={<span className="font-mono">{formatUnits(loan.collateral, v.mintInfo.decimals)}</span>} />
        <Row k="Owed" v={<span className="font-mono">{sol(loan.principal, 9)} SOL</span>} />
        <Row k={expired ? "Expired" : "Expires"} v={<span className={expired ? "text-amber-400" : ""}>{new Date(Number(loan.expiresAt) * 1000).toLocaleString()}</span>} />
      </div>
      {expired && <p className="text-xs text-amber-400">Expired: you can still repay until a keeper settles it.</p>}
      <SendButton account={account} label={`Repay ${sol(loan.principal)} SOL`} onDone={done}
        build={() => B.repayIxs(v, { borrower: address(account.address) })} />
      {!expired && (
        <div className="space-y-2 border-t border-white/10 pt-4">
          <div className="flex justify-between text-xs text-neutral-500"><span>Extend to {days} days from now</span><span>fee {sol(fee, 6)} SOL</span></div>
          <input type="range" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-full accent-lime-300" />
          <SendButton account={account} label="Extend" onDone={done}
            build={() => B.extendIxs(v, { borrower: address(account.address), termSecs: BigInt(days * 86_400) })} />
        </div>
      )}
    </div>
  );
}
