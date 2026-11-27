"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { INDEXER_URL, vaultDetail, type HistoryRow } from "@/lib/indexer";
import { num } from "@/lib/solana";

const W = 720, H = 240, PX = 8, PT = 16, PB = 28;

/** Floor per token over time: a stepped line (the floor only goes up) with a hover readout. */
export function FloorChart({ mint }: { mint: string }) {
  const [h, setH] = useState<HistoryRow[] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (INDEXER_URL) vaultDetail(mint).then((d) => setH(d?.history ?? []));
  }, [mint]);

  const g = useMemo(() => {
    if (!h || h.length < 2) return null;
    const ys = h.map((r) => r.floor_per_token);
    const min = Math.min(...ys), max = Math.max(...ys);
    const lo = min - (max - min) * 0.08, hi = max + (max - min) * 0.08 || max * 1.1 || 1;
    const x = (i: number) => PX + (i / (h.length - 1)) * (W - 2 * PX);
    const y = (v: number) => (hi === lo ? (H - PB + PT) / 2 : PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB));
    let line = `M ${x(0)} ${y(ys[0])}`;
    for (let i = 1; i < ys.length; i++) line += ` H ${x(i)} V ${y(ys[i])}`;
    const area = `${line} V ${H - PB} H ${x(0)} Z`;
    return { ys, min, max, x, y, line, area };
  }, [h]);

  if (!h || !g) return null;
  const first = h[0].block_time, last = h[h.length - 1].block_time;
  const growth = g.ys[0] > 0 ? (g.ys[g.ys.length - 1] / g.ys[0] - 1) * 100 : null;
  const i = hover ?? h.length - 1;
  const onMove = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(h.length - 1, Math.round(((fx - PX) / (W - 2 * PX)) * (h.length - 1)))));
  };
  const when = (t: number | null) => (t ? new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

  return (
    <div className="card p-6 md:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="label">Floor per token · {hover === null ? "now" : when(h[i].block_time)}</div>
          <div className="mt-1.5 text-3xl font-medium tracking-[-0.03em] num">{num(g.ys[i])} <span className="text-lg text-subtle">SOL</span></div>
        </div>
        <div className="text-right">
          {growth !== null && <div className="text-lg font-medium text-success num">+{num(growth, 3)}%</div>}
          <div className="text-xs text-subtle">{h.length} updates{first && last ? ` since ${new Date(first * 1000).toLocaleDateString()}` : ""}</div>
        </div>
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="mt-5 h-56 w-full touch-none select-none md:h-64" preserveAspectRatio="none"
        onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img"
        aria-label={`Floor rose from ${num(g.min)} to ${num(g.max)} SOL per token`}>
        <defs>
          <linearGradient id="floorFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1f5bff" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#1f5bff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((k) => (
          <line key={k} x1={0} x2={W} y1={PT + (k / 3) * (H - PT - PB)} y2={PT + (k / 3) * (H - PT - PB)} stroke="#eeede9" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={g.area} fill="url(#floorFill)" />
        <path d={g.line} pathLength={1} fill="none" stroke="#1f5bff" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="draw-line" />
        <line x1={g.x(i)} x2={g.x(i)} y1={PT} y2={H - PB} stroke="#111110" strokeOpacity="0.25" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        <circle cx={g.x(i)} cy={g.y(g.ys[i])} r="5" fill="#fff" stroke="#1f5bff" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-2 flex justify-between text-xs text-subtle">
        <span>{when(first)}</span><span>{when(last)}</span>
      </div>
    </div>
  );
}
