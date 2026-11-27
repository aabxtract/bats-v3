import type { Metadata } from "next";
import Link from "next/link";
import { LendList } from "@/components/LendList";
import { LendEstimator } from "@/components/LendEstimator";

export const metadata: Metadata = { title: "Lend" };

export default function LendPage() {
  return (
    <div className="space-y-12 pb-10 pt-8 md:pt-12">
      <LendList />
      <section className="space-y-4">
        <h2 className="text-xl font-medium tracking-[-0.02em]">What could a pool earn?</h2>
        <LendEstimator />
        <p className="text-sm text-subtle">
          How pools work and how unpaid loans are covered:{" "}
          <Link href="/docs#lend" className="text-fg underline decoration-line underline-offset-4">read the docs</Link>.
        </p>
      </section>
    </div>
  );
}
