"use client";
import { useEffect, useRef, useState } from "react";
import { num } from "@/lib/solana";

// A toy vault (illustrative numbers) that runs the real floor rules, so people can see why the floor only goes up.
interface S { vault: number; debt: number; supply: number; loan: { principal: number; collateral: number } | null }
const START: S = { vault: 100, debt: 0, supply: 1_000_000, loan: null };
const floorOf = (s: S) => (s.vault + s.debt) / s.supply;

type Action = "back" | "redeem" | "borrow" | "settle";
const ACTIONS: { k: Action; label: string; what: string }[] = [
  { k: "back", label: "Back it", what: "Someone adds 10 SOL. More SOL behind the same supply." },
  { k: "redeem", label: "Cash out", what: "A holder cashes out 50,000 tokens at the floor, minus 2%. 1.5% of it stays in the vault." },
  { k: "borrow", label: "Borrow", what: "A holder locks 100,000 tokens and borrows 90% of their floor value. The 1% fee stays in." },
  { k: "settle", label: "Loan expires", what: "The loan isn't repaid. The locked tokens are burned, the debt is written off." },
];

function apply(s: S, a: Action): S {
  const f = floorOf(s);
  switch (a) {
    case "back": return { ...s, vault: s.vault + 10 };
    case "redeem": { const t = 50_000; return { ...s, vault: s.vault - t * f * 0.985, supply: s.supply - t }; }
    case "borrow": { const c = 100_000, p = c * f * 0.9; return { ...s, vault: s.vault - p * 0.99, debt: s.debt + p, loan: { principal: p, collateral: c } }; }
    case "settle": return s.loan ? { ...s, debt: s.debt - s.loan.principal, supply: s.supply - s.loan.collateral, loan: null } : s;
  }
}

export function FloorExplainer() {
  const [s, setS] = useState(START);
  const [last, setLast] = useState<{ a: Action; delta: number; n: number } | null>(null);
  const f = floorOf(s);
  const shown = useTween(f);
  const total = s.vault + s.debt;
  const scale = Math.max(140, total * 1.15);
  const act = (a: Action) => {
    const next = apply(s, a);
    setLast({ a, delta: (floorOf(next) / f - 1) * 100, n: (last?.n ?? 0) + 1 });
    setS(next);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
      <div className="flex flex-col gap-3">
        {ACTIONS.map(({ k, label, what }) => {
          const disabled = (k === "settle" && !s.loan) || (k === "borrow" && !!s.loan) || (k === "redeem" && s.supply < 200_000);
          return (
            <button key={k} disabled={disabled} onClick={() => act(k)}
              className={`group flex items-start gap-4 rounded-[20px] border p-5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-40 ${last?.a === k ? "border-fg bg-white shadow-[0_18px_40px_-24px_rgb(40_35_55/0.4)]" : "border-line bg-white hover:border-[#cdcdc5]"}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg transition-colors ${last?.a === k ? "bg-fg text-white" : "bg-panel text-fg group-hover:bg-frame"}`}>
                {k === "back" ? "+" : k === "redeem" ? "↓" : k === "borrow" ? "⇄" : "✕"}
              </span>
              <span>
                <span className="block text-[17px] font-medium tracking-[-0.02em]">{label}</span>
                <span className="mt-1 block text-[15px] leading-relaxed text-muted">{what}</span>
              </span>
            </button>
          );
        })}
        <button onClick={() => { setS(START); setLast(null); }} className="link-arrow mt-2 self-start text-muted">Reset the vault <span aria-hidden>↺</span></button>
      </div>

      <div className="flex flex-col justify-between gap-8 rounded-[24px] border border-line bg-white p-7 md:p-9">
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[15px] text-muted">Floor per token</span>
            {last && (
              <span key={last.n} className={`swap-in rounded-full px-3 py-1 text-sm font-medium num ${last.delta > 0.0001 ? "bg-blue/10 text-blue" : "bg-panel text-muted"}`}>
                {last.delta > 0.0001 ? `+${num(last.delta, 3)}%` : "unchanged"}
              </span>
            )}
          </div>
          <div className="mt-3 text-[clamp(40px,5vw,64px)] font-medium leading-none tracking-[-0.045em] num">
            {num(shown, 5)} <span className="text-[0.4em] text-subtle">SOL</span>
          </div>
          <p className="mt-4 text-sm text-subtle">Toy numbers, real rules: the same math the BATS program runs.</p>
        </div>

        <div className="space-y-6">
          <Bar label="SOL behind the token" value={`${num(total, 5)} SOL`}
            parts={[{ w: (s.vault / scale) * 100, c: "bg-blue", t: "in the vault" }, { w: (s.debt / scale) * 100, c: "bg-orange", t: "on loan" }]} />
          <Bar label="Token supply" value={s.supply.toLocaleString("en-US")} parts={[{ w: (s.supply / START.supply) * 100, c: "bg-fg", t: "" }]} />
          <div className="rounded-2xl bg-panel p-4 text-[15px] text-muted">
            floor = (<span className="text-blue">vault</span> + <span className="text-orange">on loan</span>) ÷ supply
          </div>
        </div>
      </div>
    </div>
  );
}

function Bar({ label, value, parts }: { label: string; value: string; parts: { w: number; c: string; t: string }[] }) {
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="text-muted">{label}</span><span className="font-medium num">{value}</span></div>
      <div className="mt-2.5 flex h-4 overflow-hidden rounded-full bg-frame">
        {parts.map((p, i) => <div key={i} className={`${p.c} h-full transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]`} style={{ width: `${Math.max(0, Math.min(100, p.w))}%` }} />)}
      </div>
      {parts.some((p) => p.t) && (
        <div className="mt-2 flex gap-4 text-xs text-subtle">
          {parts.filter((p) => p.t).map((p) => <span key={p.t} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${p.c}`} />{p.t}</span>)}
        </div>
      )}
    </div>
  );
}

/** Smoothly animates a number toward `target`. */
function useTween(target: number, ms = 700) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now(), a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - k, 3);
      const x = a + (target - a) * e;
      setV(x); from.current = x;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
