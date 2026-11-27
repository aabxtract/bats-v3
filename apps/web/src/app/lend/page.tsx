import type { Metadata } from "next";
import Link from "next/link";
import { LendEstimator } from "@/components/LendEstimator";

export const metadata: Metadata = { title: "Lend" };

export default function LendPage() {
  return (
    <div className="space-y-6 pb-10 pt-8 md:pt-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-medium tracking-[-0.03em]">Lend</h1>
        <span className="tag tag-orange"><span className="dot" /> Lending pools are being built · no deposits yet</span>
      </div>
      <LendEstimator />
      <p className="text-sm text-subtle">
        How pools work, what lenders earn and how unpaid loans are covered:{" "}
        <Link href="/docs#lend" className="text-fg underline decoration-line underline-offset-4">read the docs</Link>.
      </p>
    </div>
  );
}
