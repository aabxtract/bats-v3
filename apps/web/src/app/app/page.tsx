import type { Metadata } from "next";
import { VaultList } from "@/components/VaultList";
import { MintSearch } from "@/components/MintSearch";
import { HomeStats } from "@/components/HomeStats";

export const metadata: Metadata = { title: "App" };

export default function AppHome() {
  return (
    <div className="space-y-12 pt-10">
      <section className="space-y-6">
        <h1 className="display text-5xl md:text-6xl">Find a floor</h1>
        <p className="max-w-2xl text-dim">
          Paste any Solana token's mint address to see its floor, back it with SOL, redeem, or borrow against it. No vault
          yet? Attach one: it's permissionless and costs only rent.
        </p>
        <MintSearch />
      </section>
      <HomeStats />
      <VaultList />
    </div>
  );
}
