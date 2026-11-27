"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { INDEXER_URL } from "@/lib/indexer";
import { POOLS_LIVE } from "@/lib/env";
import { num, short, sol } from "@/lib/solana";
import { TokenAvatar } from "./TokenAvatar";

interface VaultRow { mint: string; symbol: string | null; name: string | null; image: string | null; backing: string }
interface PoolRow { mint: string; value: string; lent: string; available: string }
interface Row { mint: string; symbol: string | null; name: string | null; image: string | null; backing: bigint; pool: PoolRow | null }

/** Every floored token with its lending pool (if any). Pools first, biggest first. */
export function LendList() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string>();
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!INDEXER_URL) { setRows([]); return; }
    Promise.all([fetch(`${INDEXER_URL}/vaults`).then((r) => r.json()), fetch(`${INDEXER_URL}/pools`).then((r) => (r.ok ? r.json() : []))])
      .then(([vs, ps]: [VaultRow[], PoolRow[]]) => {
        const byMint = new Map(ps.map((p) => [p.mint, p]));
        setRows(vs.map((v) => ({ mint: v.mint, symbol: v.symbol, name: v.name, image: v.image, backing: BigInt(v.backing), pool: byMint.get(v.mint) ?? null })));
      })
      .catch((e) => setErr(String(e?.message ?? e)));
  }, []);
  const shown = useMemo(() => {
    if (!rows) return null;
    const t = q.trim().toLowerCase();
    const f = t ? rows.filter((r) => [r.symbol, r.name, r.mint].some((x) => x?.toLowerCase().includes(t))) : rows;
    return [...f].sort((a, b) => Number(BigInt(b.pool?.value ?? "-1") - BigInt(a.pool?.value ?? "-1")) || Number(b.backing - a.backing));
  }, [rows, q]);

  if (err) return <p className="text-danger">Couldn&apos;t load pools: {err}</p>;
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium tracking-[-0.03em]">Lend</h1>
          {!POOLS_LIVE && <p className="mt-1 text-sm text-orange">Lending pools open with the next program upgrade.</p>}
        </div>
        <input className="input h-11 w-72 rounded-full py-0 text-[15px]" placeholder="Search tokens" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tokens" />
      </div>
      <div className="overflow-hidden rounded-[20px] border border-line bg-white">
        <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_130px] gap-4 border-b border-line-2 bg-panel px-6 py-3.5 text-[13px] text-subtle md:grid">
          <span>Token</span><span className="text-right">Pool size</span><span className="text-right">On loan</span><span className="text-right">Available</span><span />
        </div>
        {!shown ? (
          <div className="space-y-3 p-6">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-panel" />)}</div>
        ) : shown.length === 0 ? (
          <p className="p-10 text-center text-muted">No tokens yet.</p>
        ) : (
          <ul className="divide-y divide-line-2">
            {shown.map((r) => {
              const value = BigInt(r.pool?.value ?? "0"), lent = BigInt(r.pool?.lent ?? "0");
              const util = value > 0n ? Number((lent * 10_000n) / value) / 100 : 0;
              return (
                <li key={r.mint}>
                  <Link href={`/t/${r.mint}?action=lend`} className="group grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-4 transition-colors hover:bg-panel md:grid-cols-[2fr_1fr_1fr_1fr_130px] md:px-6 md:py-5">
                    <span className="flex min-w-0 items-center gap-3.5">
                      <TokenAvatar image={r.image} symbol={r.symbol} mint={r.mint} size={44} />
                      <span className="min-w-0">
                        <span className="block truncate text-[16px] font-medium">{r.symbol ? `$${r.symbol}` : short(r.mint)}</span>
                        <span className="block truncate text-sm text-subtle">{r.name ?? short(r.mint)}</span>
                      </span>
                    </span>
                    {r.pool ? (
                      <>
                        <span className="text-right num">{sol(value, 3)} <span className="text-subtle">SOL</span><span className="block text-xs text-subtle md:hidden">pool</span></span>
                        <span className="hidden text-right num md:block">{num(util, 3)}%</span>
                        <span className="hidden text-right num md:block">{sol(BigInt(r.pool.available), 3)} <span className="text-subtle">SOL</span></span>
                      </>
                    ) : (
                      <>
                        <span className="text-right text-sm text-subtle md:col-span-3">No pool yet</span>
                      </>
                    )}
                    <span className="hidden justify-end md:flex">
                      <span className="rounded-full border border-line px-4 py-2 text-sm font-medium transition-colors group-hover:border-fg group-hover:bg-fg group-hover:text-white">
                        {r.pool ? "Lend →" : "Open pool →"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
