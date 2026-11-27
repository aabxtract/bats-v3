"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { num } from "@/lib/solana";
import { TokenAvatar } from "./TokenAvatar";

// Illustrative series for the hero (labelled "Sample" in the UI). Seeded so server and client render the same first frame.
const N = 64, W = 640, H = 320, PT = 24, PB = 24;
const EVENTS = ["Trading fees routed to the floor", "Expired loan settled: supply burned", "Someone backed the floor", "Redeem fee left in the vault"];

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}
function seed(): { price: number[]; floor: number[] } {
  const r = rng(42);
  const price: number[] = [], floor: number[] = [];
  let p = 0.0000412, f = 0.0000150;
  for (let i = 0; i < N; i++) {
    p = Math.max(f * 1.6, p * (1 + (r() - 0.48) * 0.09));
    if (r() < 0.12) f *= 1.012 + r() * 0.01;
    price.push(p); floor.push(f);
  }
  return { price, floor };
}

export function HeroChart() {
  const [s, setS] = useState(seed);
  const [events, setEvents] = useState<{ id: number; text: string; pct: number }[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const r = useRef(rng(7));
  const id = useRef(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      setS(({ price, floor }) => {
        const f0 = floor[floor.length - 1];
        const bump = r.current() < 0.22;
        const f = bump ? f0 * (1.01 + r.current() * 0.012) : f0;
        const p = Math.max(f * 1.6, price[price.length - 1] * (1 + (r.current() - 0.48) * 0.08));
        if (bump) {
          const ev = { id: ++id.current, text: EVENTS[Math.floor(r.current() * EVENTS.length)], pct: (f / f0 - 1) * 100 };
          setEvents((e) => [ev, ...e].slice(0, 2));
        }
        return { price: [...price.slice(1), p], floor: [...floor.slice(1), f] };
      });
    }, 900);
    return () => clearInterval(t);
  }, []);

  const g = useMemo(() => {
    const hi = Math.max(...s.price) * 1.08, lo = 0;
    const x = (i: number) => (i / (N - 1)) * W;
    const y = (v: number) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
    const price = s.price.map((v, i) => `${i ? "L" : "M"} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
    let floor = `M 0 ${y(s.floor[0]).toFixed(1)}`;
    for (let i = 1; i < N; i++) floor += ` H ${x(i).toFixed(1)} V ${y(s.floor[i]).toFixed(1)}`;
    return { x, y, price, floor, floorArea: `${floor} V ${H} H 0 Z` };
  }, [s]);

  const i = hover ?? N - 1;
  const p = s.price[i], f = s.floor[i];
  const onMove = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect();
    setHover(Math.max(0, Math.min(N - 1, Math.round(((e.clientX - b.left) / b.width) * (N - 1)))));
  };

  return (
    <div className="relative">
      <div className="bloom absolute -inset-10 -z-10 rounded-[60px] bg-[radial-gradient(ellipse_at_30%_20%,rgb(31_91_255/0.16),transparent_60%),radial-gradient(ellipse_at_80%_90%,rgb(255_106_19/0.14),transparent_55%)] blur-2xl" />
      <div className="frame">
        <div className="frame-inner p-5 md:p-7">
          <div className="flex items-center gap-3">
            <TokenAvatar symbol="PIP" mint="pip333333333333333333333333333333" size={44} />
            <div className="min-w-0">
              <div className="text-lg font-medium tracking-[-0.02em]">Pip the Bat</div>
              <div className="text-sm text-subtle">$PIP · sample token</div>
            </div>
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-subtle">
              <span className="dot dot-live" /> Live sample
            </span>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-3">
            <Metric label="Price (SOL)" value={num(p, 3)} />
            <Metric label="Floor (SOL)" value={num(f, 3)} tone="blue" />
            <Metric label="Floor ÷ price" value={`${num((f / p) * 100, 3)}%`} />
          </div>

          <svg ref={svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-6 h-[220px] w-full touch-none select-none md:h-[280px]"
            onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Sample chart: market price moves, the floor only steps up">
            <defs>
              <linearGradient id="heroFloor" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1f5bff" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#1f5bff" stopOpacity="0.03" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((k) => <line key={k} x1="0" x2={W} y1={PT + k * (H - PT - PB)} y2={PT + k * (H - PT - PB)} stroke="#eeede9" vectorEffect="non-scaling-stroke" />)}
            <path d={g.floorArea} fill="url(#heroFloor)" />
            <path d={g.price} fill="none" stroke="#111110" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity="0.85" />
            <path d={g.floor} fill="none" stroke="#1f5bff" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <line x1={g.x(i)} x2={g.x(i)} y1={PT} y2={H - PB} stroke="#111110" strokeOpacity="0.2" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <circle cx={g.x(i)} cy={g.y(p)} r="4.5" fill="#fff" stroke="#111110" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            <circle cx={g.x(i)} cy={g.y(f)} r="5" fill="#fff" stroke="#1f5bff" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </svg>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-5 text-muted">
              <span className="flex items-center gap-2"><span className="h-0.5 w-5 rounded bg-fg" /> Market price</span>
              <span className="flex items-center gap-2"><span className="h-1 w-5 rounded bg-blue" /> Floor, only goes up</span>
            </div>
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute -bottom-6 left-4 right-4 flex flex-col gap-2 sm:left-auto sm:right-[-12px] sm:w-[320px]">
        {events.map((e) => (
          <div key={e.id} className="swap-in flex items-center gap-3 rounded-2xl border border-line bg-white/95 px-4 py-3 text-sm shadow-[0_18px_40px_-18px_rgb(40_35_55/0.4)] backdrop-blur">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue/10 text-blue">↑</span>
            <span className="min-w-0 flex-1 truncate">{e.text}</span>
            <span className="font-medium text-blue num">+{num(e.pct, 2)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Metric({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: "blue" }) {
  return (
    <div className="min-w-0 rounded-2xl bg-panel p-3.5 md:p-4">
      <div className="truncate text-xs text-subtle md:text-[13px]">{label}</div>
      <div className={`mt-1 truncate text-[15px] font-medium tracking-[-0.02em] num md:text-lg ${tone === "blue" ? "text-blue" : ""}`}>
        {value}{unit && <span className="text-xs text-subtle md:text-sm"> {unit}</span>}
      </div>
    </div>
  );
}
