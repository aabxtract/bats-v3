import { Suspense } from "react";
import { LaunchForm } from "@/components/LaunchForm";

export default function LaunchPage() {
  return (
    <div className="mx-auto max-w-xl space-y-6 pb-10 pt-8 md:pt-12">
      <div>
        <h1 className="text-[28px] font-medium tracking-[-0.03em]">Launch a token</h1>
        <p className="mt-1.5 text-sm text-subtle">1B supply · floor vault from the first trade · graduates at ~85 SOL · 20–100% of fees to the floor</p>
      </div>
      <Suspense fallback={<div className="card text-subtle">Loading…</div>}>
        <LaunchForm />
      </Suspense>
    </div>
  );
}
