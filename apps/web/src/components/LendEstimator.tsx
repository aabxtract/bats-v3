"use client";
import { useState } from "react";
import { num } from "@/lib/solana";

// Lenders earn 1% of every pool-funded loan (the program keeps that share of the 2% fee in the pool).
const LENDER_FEE = 0.01;

/** Earnings calculator for a lending pool. Every input is visible; nothing here is a live rate. */
export function LendEstimator() {
  const [deposit, setDeposit] = useState(10);
  const [util, setUtil] = useState(50);
  const [term, setTerm] = useState(7);
  const loansPerYear = 365 / term;
  const apr = (util / 100) * LENDER_FEE * loansPerYear;
  const yearly = deposit * apr;
  const lent = (deposit * util) / 100;

  return (
    <div className="grid gap-8 rounded-[28px] border border-line bg-white p-6 shadow-[0_30px_80px_-40px_rgb(40_35_55/0.35)] md:grid-cols-[1fr_1.1fr] md:p-8">
      <div className="space-y-7">
        <Slider label="You deposit" value={deposit} unit="SOL" min={1} max={500} step={1} onChange={setDeposit} />
        <Slider label="Share of the pool on loan" value={util} unit="%" min={5} max={95} step={5} onChange={setUtil} />
        <Slider label="Average loan length" value={term} unit={term === 1 ? "day" : "days"} min={1} max={30} step={1} onChange={setTerm} />
        <p className="text-xs leading-relaxed text-subtle">
          Lenders earn 1% of every loan the pool funds (1.5% when the token has no creator). Assumes loans renew at the same
          rate and nothing is compounded. Real earnings depend on how much people borrow.
        </p>
      </div>
      <div className="flex flex-col justify-between gap-8 rounded-[20px] bg-night p-6 text-white md:p-7">
        <div>
          <div className="text-sm text-white/50">Estimated yearly return</div>
          <div className="mt-2 text-[clamp(36px,4.4vw,54px)] font-medium leading-none tracking-[-0.045em] num">
            {num(apr * 100, 3)}<span className="text-[0.5em] text-white/50">%</span>
          </div>
          <div className="mt-3 text-white/70 num">≈ {num(yearly, 4)} SOL a year on {num(deposit)} SOL</div>
        </div>
        <div className="space-y-3">
          <div className="flex justify-between text-sm"><span className="text-white/50">On loan</span><span className="num">{num(lent, 4)} SOL</span></div>
          <div className="h-3 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-[linear-gradient(90deg,#1f5bff,#5b8cff)] transition-[width] duration-500" style={{ width: `${util}%` }} />
          </div>
          <div className="flex justify-between text-sm"><span className="text-white/50">Available to withdraw</span><span className="num">{num(deposit - lent, 4)} SOL</span></div>
        </div>
      </div>
    </div>
  );
}

function Slider({ label, value, unit, min, max, step, onChange }: {
  label: string; value: number; unit: string; min: number; max: number; step: number; onChange: (n: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] text-muted">{label}</span>
        <span className="text-xl font-medium tracking-[-0.03em] num">{value} <span className="text-base text-subtle">{unit}</span></span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="range mt-3 w-full" style={{ ["--p" as string]: `${pct}%` }} />
    </label>
  );
}
