"use client";
import { useEffect, useState } from "react";
import { address } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import * as B from "@bats/sdk";
import { fetcher, num, parseUnits, rpc, sol } from "@/lib/solana";
import { POOLS_LIVE } from "@/lib/env";
import { SendButton } from "./TokenView";

/** Lend tab: deposit SOL into this token's lending pool, see your stake, withdraw what isn't lent out. */
export function LendForm({ v, pv, account, reload }: { v: B.VaultView; pv: B.PoolView | null; account: UiWalletAccount; reload: () => Promise<void> }) {
  const me = address(account.address);
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [amt, setAmt] = useState("");
  const [pos, setPos] = useState<B.PositionState | null>(null);
  const [solBal, setSolBal] = useState<bigint>();
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (pv) B.loadPosition(fetcher, pv.pool, me).then(setPos);
    rpc.getBalance(me).send().then((r) => setSolBal(BigInt(r.value)));
  }, [pv, me, nonce]);

  if (!POOLS_LIVE) {
    return (
      <div className="space-y-2 py-4 text-center">
        <p className="font-medium">Lending pools open with the next program upgrade.</p>
        <p className="text-sm text-subtle">Deposit SOL into this token&apos;s pool and earn 1% of every loan it funds.</p>
      </div>
    );
  }
  if (!pv) return <p className="py-6 text-center text-sm text-subtle">Loading pool…</p>;
  const st = pv.state;
  const stake = B.positionValue(pv, pos);
  const util = st && pv.value > 0n ? Number((st.lent * 10_000n) / pv.value) / 100 : 0;
  const lamports = parseUnits(amt, 9);
  const first = !st || st.totalShares === 0n;
  const tooSmall = mode === "deposit" && first && lamports > 0n && lamports < B.MIN_FIRST_POOL_DEPOSIT;
  // Withdraw: convert SOL to shares (all shares when asking for the whole stake).
  const sharesFor = (l: bigint) => (!st || !pos || pv.value === 0n ? 0n : l >= stake ? pos.shares : (l * st.totalShares) / pv.value);
  const maxOut = stake < pv.available ? stake : pv.available;
  const over = mode === "deposit" ? solBal !== undefined && lamports > solBal : lamports > maxOut;
  const done = async () => { setAmt(""); setNonce((n) => n + 1); await reload(); };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Box k="Pool" v={`${sol(pv.value, 3)} SOL`} />
        <Box k="On loan" v={`${num(util, 3)}%`} />
        <Box k="Your stake" v={`${sol(stake, 4)} SOL`} />
      </div>
      {util > 0 && (
        <div className="h-2 overflow-hidden rounded-full bg-frame"><div className="h-full rounded-full bg-blue" style={{ width: `${Math.min(100, util)}%` }} /></div>
      )}
      <div className="grid grid-cols-2 gap-1 rounded-full bg-frame p-1 text-sm">
        {(["deposit", "withdraw"] as const).map((m) => (
          <button key={m} type="button" onClick={() => { setMode(m); setAmt(""); }} disabled={m === "withdraw" && !pos}
            className={`rounded-full py-2 font-medium capitalize disabled:opacity-40 ${mode === m ? "bg-white text-fg shadow-sm" : "text-muted hover:text-fg"}`}>{m}</button>
        ))}
      </div>
      <div className="flex items-center justify-between text-xs text-subtle">
        <span>{mode === "deposit" ? `Wallet: ${solBal === undefined ? "…" : sol(solBal, 4)} SOL` : `Withdrawable now: ${sol(maxOut, 4)} SOL`}</span>
        {mode === "withdraw" && maxOut > 0n && (
          <button className="font-medium text-blue" onClick={() => setAmt((Number(maxOut) / 1e9).toString())}>max</button>
        )}
      </div>
      <input className="input" placeholder="0.0 SOL" value={amt} onChange={(e) => setAmt(e.target.value)} />
      {tooSmall && <p className="text-xs text-orange">The first deposit into a pool must be at least 0.01 SOL.</p>}
      {over && <p className="text-xs text-orange">{mode === "deposit" ? "More than your balance." : "More than you can withdraw right now: the rest is lent out."}</p>}
      {mode === "deposit" ? (
        <SendButton account={account} label={first ? "Open the pool and deposit" : "Deposit"} disabled={lamports === 0n || tooSmall || over} onDone={done}
          build={() => B.poolDepositIxs(v, pv, { lender: me, lamports })} />
      ) : (
        <SendButton account={account} label="Withdraw" disabled={lamports === 0n || over || sharesFor(lamports) === 0n} onDone={done}
          build={() => B.poolWithdrawIxs(pv, { lender: me, shares: sharesFor(lamports) })} />
      )}
      <p className="text-xs leading-relaxed text-subtle">
        Lenders earn 1% of every loan this pool funds (1.5% if the token has no creator). You can withdraw anything not lent
        out, any time. If a loan isn&apos;t repaid, its collateral is cashed out at the floor, which covers the loan.
      </p>
    </div>
  );
}

function Box({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl bg-panel p-3">
      <div className="text-[11px] text-subtle">{k}</div>
      <div className="mt-0.5 truncate text-sm font-medium num">{v}</div>
    </div>
  );
}
