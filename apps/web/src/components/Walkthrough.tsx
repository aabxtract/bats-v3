"use client";
import { useEffect, useState } from "react";
import { BatMark } from "./Nav";
import { TokenAvatar } from "./TokenAvatar";
import { num } from "@/lib/solana";

// Illustrative tokens for the product window (labelled "Sample data" in the UI).
const TOKENS = [
  { sym: "MOTH", name: "Moth Coin", mint: "moth11111111111111111111111111111", price: "0.0000412", floor: "0.0000169", ratio: 41, ch: "+6.2%" },
  { sym: "GLOW", name: "Glowworm", mint: "glow22222222222222222222222222222", price: "0.0000088", floor: "0.0000031", ratio: 35, ch: "+2.9%" },
  { sym: "PIP", name: "Pip the Bat", mint: "pip333333333333333333333333333333", price: "0.0001930", floor: "0.0000521", ratio: 27, ch: "-1.4%" },
  { sym: "NOVA", name: "Nova Dog", mint: "nova4444444444444444444444444444", price: "0.0000267", floor: "0.0000053", ratio: 20, ch: "+11.8%" },
  { sym: "KITE", name: "Kite", mint: "kite5555555555555555555555555555", price: "0.0000049", floor: "0.0000007", ratio: 14, ch: "+0.6%" },
];
const SCENES = ["Trade", "Borrow", "Private"] as const;
type Scene = (typeof SCENES)[number];

export function Walkthrough() {
  const [scene, setScene] = useState<Scene>("Trade");
  const [row, setRow] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setScene((s) => SCENES[(SCENES.indexOf(s) + 1) % SCENES.length]), 4200);
    return () => clearInterval(t);
  }, [paused]);
  const t = TOKENS[row];

  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="frame">
        <div className="frame-inner">
          <header className="flex h-14 items-center justify-between gap-4 border-b border-line-2 px-5 md:h-16 md:px-6">
            <span className="flex items-center gap-2 text-[15px] font-semibold">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-fg text-white"><BatMark className="h-3 w-3" /></span> <span className="font-brand font-normal">BATS</span>
            </span>
            <div className="hidden gap-7 text-xs text-subtle sm:flex">
              <span className="text-fg">Borrow</span><span>Lend</span><span>Launch</span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[11px] text-subtle">
              <span className="h-1.5 w-1.5 rounded-full bg-orange" /> Sample data
            </span>
          </header>

          <div className="grid md:h-[560px] md:grid-cols-[minmax(0,1fr)_330px]">
            {/* market */}
            <div className="min-w-0 border-line-2 p-5 md:border-r md:p-7">
              <div className="flex items-end justify-between gap-3">
                <div><div className="text-[11px] text-subtle">Explore</div><h3 className="text-xl font-medium tracking-[-0.03em]">Floored tokens</h3></div>
                <span className="hidden items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-subtle sm:inline-flex">⌕ Search tokens</span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-panel p-4">
                  <div className="text-[11px] text-subtle">Highest floor ÷ price</div>
                  <div className="mt-2 flex items-center gap-2 font-medium"><TokenAvatar symbol="MOTH" mint={TOKENS[0].mint} size={22} />MOTH</div>
                  <div className="mt-1 text-xs text-muted">Floor is <b className="font-medium text-blue">41%</b> of price</div>
                </div>
                <div className="rounded-2xl bg-panel p-4">
                  <div className="text-[11px] text-subtle">Floors this week</div>
                  <div className="mt-2 font-mono text-lg font-medium">+12.4%</div>
                  <div className="mt-1 text-xs text-muted">Floors only go up</div>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-[1.5fr_1fr_1fr] px-2 text-[11px] text-subtle sm:grid-cols-[1.6fr_1fr_1fr_0.8fr]">
                <span>Token</span><span className="text-right">Price</span><span className="text-right">Floor</span><span className="hidden text-right sm:block">24h</span>
              </div>
              <div className="mt-2 space-y-1">
                {TOKENS.map((k, i) => (
                  <button key={k.sym} onClick={() => setRow(i)}
                    className={`grid w-full grid-cols-[1.5fr_1fr_1fr] items-center rounded-xl px-2 py-2.5 text-left text-sm transition-colors sm:grid-cols-[1.6fr_1fr_1fr_0.8fr] ${i === row ? "bg-panel" : "hover:bg-panel/60"}`}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <TokenAvatar symbol={k.sym} mint={k.mint} size={28} />
                      <span className="min-w-0"><span className="block truncate font-medium">{k.name}</span><span className="block text-[11px] text-subtle">{k.sym}</span></span>
                    </span>
                    <span className="text-right font-mono text-xs">{k.price}</span>
                    <span className="text-right font-mono text-xs text-blue">{k.floor}</span>
                    <span className={`hidden text-right font-mono text-xs sm:block ${k.ch.startsWith("-") ? "text-danger" : "text-success"}`}>{k.ch}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* action panel */}
            <div className="flex min-w-0 flex-col border-t border-line-2 bg-panel/50 p-5 md:border-t-0 md:p-6">
              <div className="flex items-center gap-2.5">
                <TokenAvatar symbol={t.sym} mint={t.mint} size={34} />
                <div className="min-w-0"><div className="font-medium">{t.name}</div><div className="text-[11px] text-subtle">Floor {t.floor} SOL · {t.ratio}% of price</div></div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-frame p-1 text-xs">
                {SCENES.map((s) => (
                  <button key={s} onClick={() => setScene(s)}
                    className={`rounded-full py-1.5 font-medium transition-colors ${scene === s ? "bg-white text-fg shadow-sm" : "text-subtle hover:text-fg"}`}>{s}</button>
                ))}
              </div>
              <div key={`${scene}-${row}`} className="swap-in mt-4 flex flex-1 flex-col gap-3">
                {scene === "Trade" && (
                  <>
                    <Field k="You pay" v="1.00 SOL" />
                    <Field k="You receive" v={`≈ ${Math.round(1 / Number(t.price)).toLocaleString()} ${t.sym}`} />
                    <Row k="Route" v="Bonding curve" /><Row k="Slippage" v="1%" />
                    <div className="mt-auto"><Fake label={`Buy ${t.sym}`} tone="blue" /></div>
                  </>
                )}
                {scene === "Borrow" && (
                  <>
                    <Field k="Lock" v={`2,000,000 ${t.sym}`} />
                    <div className="rounded-2xl border border-line bg-white p-3.5">
                      <div className="flex justify-between text-[11px] text-subtle"><span>You borrow</span><span>max 90% of floor</span></div>
                      <div className="mt-1 font-mono text-lg font-medium">{num(2_000_000 * Number(t.floor) * 0.9, 3)} SOL</div>
                      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-frame"><div className="h-full w-[90%] rounded-full bg-blue" /></div>
                    </div>
                    <Row k="Interest" v="None" /><Row k="Liquidation" v="Never" /><Row k="Term" v="30 days" />
                    <div className="mt-auto"><Fake label="Borrow" tone="dark" /></div>
                  </>
                )}
                {scene === "Private" && (
                  <>
                    <div className="rounded-2xl bg-fg p-4 text-white">
                      <div className="text-[11px] text-white/50">Private balance</div>
                      <div className="mt-1 font-mono text-2xl font-medium">0.412 SOL</div>
                      <div className="mt-2 text-[11px] text-white/50">Held in Privacy Rings. Where it goes next stays private.</div>
                    </div>
                    <label className="flex items-center justify-between rounded-2xl border border-line bg-white p-3.5 text-sm">
                      Send loans to private balance
                      <span className="relative h-5 w-9 rounded-full bg-orange"><span className="absolute right-0.5 top-0.5 h-4 w-4 rounded-full bg-white" /></span>
                    </label>
                    <Row k="Back a floor" v="from private balance" />
                    <div className="mt-auto"><Fake label={`Back ${t.sym} privately`} tone="orange" /></div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 flex justify-center gap-2">
        {SCENES.map((s) => (
          <button key={s} onClick={() => setScene(s)} aria-label={s}
            className={`h-1.5 rounded-full transition-all duration-300 ${scene === s ? "w-8 bg-fg" : "w-1.5 bg-line"}`} />
        ))}
      </div>
    </div>
  );
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3.5">
      <div className="text-[11px] text-subtle">{k}</div>
      <div className="mt-1 truncate font-mono text-base font-medium">{v}</div>
    </div>
  );
}
function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between px-1 text-xs"><span className="text-subtle">{k}</span><span className="text-fg">{v}</span></div>;
}
function Fake({ label, tone }: { label: string; tone: "blue" | "dark" | "orange" }) {
  const c = tone === "blue" ? "bg-blue" : tone === "orange" ? "bg-orange" : "bg-fg";
  return <div className={`grid h-11 place-items-center rounded-full text-sm font-medium text-white ${c}`}>{label}</div>;
}
