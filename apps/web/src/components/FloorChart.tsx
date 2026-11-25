"use client";
import { useEffect, useState } from "react";
import { INDEXER_URL, vaultDetail, type HistoryRow } from "@/lib/indexer";

/** Floor per token over time (step line; the floor only goes up). Hidden without the indexer or with < 2 points. */
export function FloorChart({ mint }: { mint: string }) {
  const [h, setH] = useState<HistoryRow[] | null>(null);
  useEffect(() => {
    if (INDEXER_URL) vaultDetail(mint).then((d) => setH(d?.history ?? []));
  }, [mint]);
  if (!h || h.length < 2) return null;
  const W = 600, H = 120, P = 6;
  const ys = h.map((r) => r.floor_per_token);
  const min = Math.min(...ys), max = Math.max(...ys);
  const x = (i: number) => P + (i / (h.length - 1)) * (W - 2 * P);
  const y = (v: number) => (max === min ? H / 2 : H - P - ((v - min) / (max - min)) * (H - 2 * P));
  let d = `M ${x(0)} ${y(ys[0])}`;
  for (let i = 1; i < ys.length; i++) d += ` H ${x(i)} V ${y(ys[i])}`;
  const first = h[0].block_time, last = h[h.length - 1].block_time;
  return (
    <div className="card">
      <div className="flex justify-between">
        <div className="label">Floor history</div>
        <div className="text-xs text-neutral-500">{h.length} updates{first && last ? ` · ${new Date(first * 1000).toLocaleDateString()} – ${new Date(last * 1000).toLocaleDateString()}` : ""}</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-28 w-full" role="img" aria-label={`Floor rose from ${min.toPrecision(3)} to ${max.toPrecision(3)} SOL per token`}>
        <path d={d} fill="none" stroke="#bef264" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
