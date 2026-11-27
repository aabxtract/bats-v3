import { Suspense } from "react";
import { LaunchForm } from "@/components/LaunchForm";

export default function LaunchPage() {
  return (
    <div className="grid items-start gap-12 pb-10 pt-12 md:pt-20 lg:grid-cols-[1fr_460px] lg:gap-16">
      <div className="space-y-8">
        <span className="tag tag-orange">Launch</span>
        <h1 className="headline text-[clamp(2.5rem,5vw,4rem)]">Launch a meme. <span>With a floor from trade one.</span></h1>
        <p className="text-lg leading-relaxed text-muted md:text-xl">
          Your token goes out on a Meteora bonding curve, and its BATS floor vault is created in the same transaction. A share
          of every trade&apos;s fee flows into the floor, so it rises with volume. Holders can redeem or borrow from day one.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            ["1B", "supply · no mint authority"],
            ["~85 SOL", "raised to graduate to DAMM v2"],
            ["20–100%", "of fees to the floor, your call"],
          ].map(([big, small]) => (
            <div key={big} className="rounded-[18px] bg-panel p-5">
              <div className="text-[28px] font-medium tracking-[-0.03em] num">{big}</div>
              <div className="mt-1 text-sm text-muted">{small}</div>
            </div>
          ))}
        </div>
        <ul className="space-y-3">
          {[
            "You keep the rest of the fee share, plus 0.5% of every loan taken against your token.",
            "The floor share is written on-chain at launch and can never be changed. Holders can trust it.",
            "Graduated liquidity is locked forever; its fees keep feeding the floor.",
          ].map((t) => (
            <li key={t} className="flex gap-3 text-muted"><span className="font-mono font-medium text-blue">→</span>{t}</li>
          ))}
        </ul>
      </div>
      <Suspense fallback={<div className="card text-subtle">Loading…</div>}>
        <LaunchForm />
      </Suspense>
    </div>
  );
}
