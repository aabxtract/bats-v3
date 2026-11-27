"use client";
import { useState } from "react";

/** Landing visual: a private balance that only its owner can reveal. Sample numbers. */
export function PrivateCard() {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <div className="bloom absolute -inset-8 -z-10 rounded-[48px] bg-[radial-gradient(ellipse_at_30%_30%,rgb(31_91_255/0.35),transparent_60%),radial-gradient(ellipse_at_80%_80%,rgb(255_106_19/0.25),transparent_60%)] blur-2xl" />
      <div className="rounded-[28px] border border-white/10 bg-white/[0.04] p-7 backdrop-blur md:p-9">
        <div className="flex items-center justify-between">
          <span className="text-sm text-white/50">Private balance</span>
          <button onClick={() => setShown(!shown)} className="rounded-full border border-white/15 px-4 py-1.5 text-sm text-white/80 transition-colors hover:bg-white/10">
            {shown ? "Hide" : "Reveal"}
          </button>
        </div>
        <div className="mt-4 h-[64px] text-[clamp(40px,5vw,56px)] font-medium leading-none tracking-[-0.045em] num">
          {shown ? <span className="swap-in inline-block">4.2500 <span className="text-[0.45em] text-white/50">SOL</span></span> : <span className="text-white/30">••••••</span>}
        </div>
        <p className="mt-3 text-sm text-white/50">Only your wallet can see this. On-chain, it&apos;s a ring of encrypted notes.</p>
        <div className="mt-8 space-y-2.5">
          {[
            ["Loan paid out privately", "+1.0000"],
            ["Backed $MOTH privately", "−0.2500"],
            ["Creator payout received", "+0.0412"],
          ].map(([t, a]) => (
            <div key={t} className="flex items-center justify-between rounded-2xl bg-white/[0.05] px-4 py-3.5 text-[15px]">
              <span className="flex items-center gap-3"><span className="h-2 w-2 rounded-full bg-orange" />{t}</span>
              <span className="num text-white/70">{shown ? `${a} SOL` : "•••"}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
