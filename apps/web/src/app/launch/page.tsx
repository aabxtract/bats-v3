import { Suspense } from "react";
import { LaunchForm } from "@/components/LaunchForm";

export default function LaunchPage() {
  return (
    <div className="grid gap-10 pt-10 lg:grid-cols-[1fr_440px]">
      <div className="space-y-6">
        <h1 className="text-5xl font-black leading-tight">Launch with a floor from the first trade.</h1>
        <p className="text-lg text-neutral-400">
          Your token goes out on a Meteora bonding curve with its BATS floor vault created in the same transaction. A share of
          trading fees flows into the floor, so it rises with volume. Holders can redeem at the floor or borrow against it
          from day one.
        </p>
        <ul className="space-y-2 text-neutral-400">
          <li>• 1B supply, no mint authority, graduates to Meteora DAMM v2</li>
          <li>• You earn the rest of the fee share, plus 0.5% of every loan against your token</li>
          <li>• The floor share is recorded on-chain and can&apos;t be changed later</li>
        </ul>
      </div>
      <Suspense fallback={<div className="card text-neutral-500">Loading…</div>}>
        <LaunchForm />
      </Suspense>
    </div>
  );
}
