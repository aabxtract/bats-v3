"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import * as B from "@bats/sdk";
import { b64, listVaults, prices, rpc, sol, short, tokenMeta, type TokenMeta } from "@/lib/solana";

interface Row { mint: string; backing: bigint; debt: bigint; ratio?: number; meta: TokenMeta }

export function VaultList() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string>();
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
          const floorSolPerToken = (f.floor * 10 ** mi.decimals) / 1e9;
          const p = px.usd[v.state.mint];
          return {
            mint: v.state.mint, backing: f.backing, debt: v.state.debt,
            ratio: p && px.sol ? (floorSolPerToken * px.sol) / p : undefined,
            meta: await tokenMeta(v.state.mint),
          };
        }),
      );
      out.sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0) || Number(b.backing - a.backing));
      setRows(out);
    })().catch((e) => setErr(String(e?.message ?? e)));
  }, []);

  if (err) return <p className="text-blood">Couldn&apos;t load vaults: {err}</p>;
  if (!rows) return <p className="text-faint">Loading vaults…</p>;
  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between"><h2 className="display text-3xl">Floored tokens</h2><span className="label">sorted by floor ÷ price</span></div>
      {rows.length === 0 && <p className="text-faint">No vaults yet. Paste a mint above to attach the first one.</p>}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <Link key={r.mint} href={`/t/${r.mint}`} className="card block">
            <div className="flex items-center gap-3">
              {r.meta.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.meta.image} alt="" className="h-11 w-11 border-2 border-paper object-cover" />
              ) : (
                <div className="grid h-11 w-11 place-items-center border-2 border-paper bg-slab-2 font-mono text-xs text-faint">?</div>
              )}
              <div className="min-w-0">
                <div className="truncate font-extrabold">{r.meta.symbol ? `$${r.meta.symbol}` : short(r.mint)}</div>
                <div className="truncate text-xs text-faint">{r.meta.name ?? r.mint}</div>
              </div>
              <div className="ml-auto text-right">
                <div className="font-mono text-xl font-bold text-acid">{r.ratio !== undefined ? `${(r.ratio * 100).toFixed(1)}%` : "—"}</div>
                <div className="text-[10px] uppercase tracking-widest text-faint">floor / price</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t-2 border-slab-2 pt-3 text-sm">
              <div>
                <div className="label">Backing</div>
                <div className="font-mono">{sol(r.backing)} SOL</div>
              </div>
              <div>
                <div className="label">On loan</div>
                <div className="font-mono">{sol(r.debt)} SOL</div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
