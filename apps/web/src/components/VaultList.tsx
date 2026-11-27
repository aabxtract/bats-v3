"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { isAddress } from "@solana/kit";
import * as B from "@bats/sdk";
import { b64, listVaults, num, prices, rpc, sol, short, tokenMeta, type TokenMeta } from "@/lib/solana";
import { TokenAvatar } from "./TokenAvatar";

interface Row { mint: string; backing: bigint; debt: bigint; floorSol: number; ratio?: number; meta: TokenMeta }
type Sort = "backing" | "ratio" | "debt";

export function VaultList() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string>();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("backing");
  useEffect(() => {
    (async () => {
      const vaults = await listVaults();
      const mints = vaults.map((v) => v.state.mint);
      const [rentAcc, mintAccs, px] = await Promise.all([
        rpc.getAccountInfo(B.RENT_SYSVAR, { encoding: "base64" }).send(),
        mints.length ? rpc.getMultipleAccounts(mints, { encoding: "base64" }).send() : Promise.resolve({ value: [] }),
        prices(mints),
      ]);
      const rent = B.decodeRent(b64(rentAcc.value!.data[0]));
      const out = await Promise.all(
        vaults.map(async (v, i): Promise<Row> => {
          const m = mintAccs.value[i];
          const mi = m ? B.decodeMint(b64(m.data[0])) : { supply: 0n, decimals: 0 };
          const f = B.floorOf(v.lamports, v.state.debt, mi.supply, rent);
          const floorSol = (f.floor * 10 ** mi.decimals) / 1e9;
          const p = px.usd[v.state.mint];
          return {
            mint: v.state.mint, backing: f.backing, debt: v.state.debt, floorSol,
            ratio: p && px.sol ? (floorSol * px.sol) / p : undefined,
            meta: await tokenMeta(v.state.mint),
          };
        }),
      );
      setRows(out);
    })().catch((e) => setErr(String(e?.message ?? e)));
  }, []);

  const shown = useMemo(() => {
    if (!rows) return null;
    const t = q.trim().toLowerCase();
    const f = t ? rows.filter((r) => [r.meta.symbol, r.meta.name, r.mint].some((x) => x?.toLowerCase().includes(t))) : rows;
    const key = (r: Row) => (sort === "ratio" ? r.ratio ?? -1 : Number(sort === "debt" ? r.debt : r.backing));
    return [...f].sort((a, b) => key(b) - key(a));
  }, [rows, q, sort]);

  if (err) return <p className="text-danger">Couldn&apos;t load tokens: {err}</p>;
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-[28px] font-medium tracking-[-0.03em]">Borrow</h1>
        <div className="flex flex-wrap items-center gap-3">
          <input className="input h-11 w-72 rounded-full py-0 text-[15px]" placeholder="Search, or paste any mint" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter tokens" />
          <div className="flex gap-1 rounded-full bg-frame p-1 text-sm">
            {([["backing", "Backing"], ["ratio", "Floor ÷ price"], ["debt", "On loan"]] as [Sort, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setSort(k)} className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${sort === k ? "bg-white text-fg shadow-sm" : "text-muted hover:text-fg"}`}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-[20px] border border-line bg-white">
        <div className="hidden grid-cols-[2fr_1.4fr_1fr_1fr_1fr_120px] gap-4 border-b border-line-2 bg-panel px-6 py-3.5 text-[13px] text-subtle md:grid">
          <span>Token</span><span className="text-right">Floor per token</span><span className="text-right">Floor ÷ price</span>
          <span className="text-right">Backing</span><span className="text-right">On loan</span><span />
        </div>
        {!shown ? (
          <div className="space-y-3 p-6">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-panel" />)}</div>
        ) : shown.length === 0 ? (
          isAddress(q.trim()) ? (
            <Link href={`/t/${q.trim()}`} className="flex items-center justify-between gap-4 p-6 transition-colors hover:bg-panel">
              <span><span className="block font-medium">{short(q.trim())}</span><span className="text-sm text-subtle">No floor yet: open it to attach one, or trade it.</span></span>
              <span className="rounded-full bg-fg px-4 py-2 text-sm font-medium text-white">Open →</span>
            </Link>
          ) : (
            <p className="p-10 text-center text-muted">{rows?.length ? "No token matches. Paste a mint address to open any token." : "No tokens yet. Paste a mint address to attach the first floor."}</p>
          )
        ) : (
          <ul className="divide-y divide-line-2">
            {shown.map((r) => (
              <li key={r.mint}>
                <Link href={`/t/${r.mint}`} className="group grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-4 transition-colors hover:bg-panel md:grid-cols-[2fr_1.4fr_1fr_1fr_1fr_120px] md:px-6 md:py-5">
                  <span className="flex min-w-0 items-center gap-3.5">
                    <TokenAvatar image={r.meta.image} symbol={r.meta.symbol} mint={r.mint} size={44} />
                    <span className="min-w-0">
                      <span className="block truncate text-[16px] font-medium">{r.meta.symbol ? `$${r.meta.symbol}` : short(r.mint)}</span>
                      <span className="block truncate text-sm text-subtle">{r.meta.name ?? short(r.mint)}</span>
                    </span>
                  </span>
                  <span className="hidden text-right num md:block">{num(r.floorSol)} <span className="text-subtle">SOL</span></span>
                  <span className="hidden text-right num text-blue md:block">{r.ratio !== undefined ? `${num(r.ratio * 100, 3)}%` : "—"}</span>
                  <span className="text-right num">
                    {sol(r.backing)} <span className="text-subtle">SOL</span>
                    <span className="block text-xs text-subtle md:hidden">backing</span>
                  </span>
                  <span className="hidden text-right num md:block">{sol(r.debt)} <span className="text-subtle">SOL</span></span>
                  <span className="hidden justify-end md:flex">
                    <span className="rounded-full border border-line px-4 py-2 text-sm font-medium transition-colors group-hover:border-fg group-hover:bg-fg group-hover:text-white">Borrow →</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
