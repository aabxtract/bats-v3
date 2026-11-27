import type { Metadata } from "next";
import { VaultList } from "@/components/VaultList";
import { MintSearch } from "@/components/MintSearch";
import { HomeStats } from "@/components/HomeStats";

export const metadata: Metadata = { title: "Borrow" };

const FACTS = [
  ["Up to 90%", "of your tokens' floor value"],
  ["0% interest", "a flat 2% fee, once"],
  ["No liquidations", "price can't close your loan"],
  ["SOL, USDC or stocks", "paid out however you like"],
];

export default function BorrowPage() {
  return (
    <div className="space-y-16 pb-10 pt-12 md:space-y-20 md:pt-20">
      <section className="space-y-8">
        <span className="tag tag-blue">Borrow</span>
        <h1 className="headline max-w-3xl text-[clamp(2.5rem,5vw,4rem)]">
          Borrow against your memes. <span>Keep the upside.</span>
        </h1>
        <p className="max-w-2xl text-lg leading-relaxed text-muted">
          Lock tokens and borrow against their floor: the price you can always cash out at. Repay any time to get every token
          back. Don&apos;t repay, and you simply keep the SOL.
        </p>
        <MintSearch />
        <div className="grid max-w-4xl grid-cols-2 gap-3 pt-2 md:grid-cols-4">
          {FACTS.map(([a, b]) => (
            <div key={a} className="rounded-[18px] bg-panel p-5">
              <div className="text-lg font-medium tracking-[-0.02em]">{a}</div>
              <div className="mt-1 text-sm text-muted">{b}</div>
            </div>
          ))}
        </div>
      </section>
      <HomeStats />
      <VaultList />
    </div>
  );
}
