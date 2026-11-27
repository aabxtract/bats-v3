import { Suspense } from "react";
import { LaunchForm } from "@/components/LaunchForm";

export default function LaunchPage() {
  return (
    <div className="grid items-start gap-10 pt-10 lg:grid-cols-[1fr_440px]">
      <div className="space-y-8">
        <span className="tag text-blue">Launchpad</span>
        <span className="tag tag-orange">Launch</span>
        <h1 className="display text-[clamp(32px,3.6vw,46px)]">Launch a meme that&apos;s <span className="text-orange">worth more</span></h1>
        <p className="text-lg text-muted">
          Your token goes out on a Meteora bonding curve, and its BATS floor vault is created in the same transaction. A share
          of every trade&apos;s fee flows into the floor, so it rises with volume. Holders can redeem or borrow from day one.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            ["1B", "supply · no mint authority"],
            ["~85 SOL", "raised to graduate to DAMM v2"],
            ["20–100%", "of fees to the floor, your call"],
          ].map(([big, small]) => (
            <div key={big} className="card card-flat">
              <div className="font-mono text-2xl font-medium text-blue">{big}</div>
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
