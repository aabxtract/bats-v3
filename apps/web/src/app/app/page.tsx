import type { Metadata } from "next";
import { VaultList } from "@/components/VaultList";
import { MintSearch } from "@/components/MintSearch";
import { HomeStats } from "@/components/HomeStats";

export const metadata: Metadata = { title: "App" };

export default function AppHome() {
  return (
    <div className="space-y-12 pt-10">
      <section className="space-y-6">
        <span className="tag">Trade · Borrow · Back</span>
        <h1 className="display text-[clamp(32px,3.6vw,46px)]">Make your memes <span className="text-blue">do more</span></h1>
        <p className="max-w-2xl text-lg text-muted">
          Trade any floored token, borrow SOL or USDC against it, or back its floor, privately if you like. Paste a mint to
          find it. No vault yet? Attach one: it's permissionless and costs only rent.
        </p>
        <MintSearch />
      </section>
      <HomeStats />
      <VaultList />
    </div>
  );
}
