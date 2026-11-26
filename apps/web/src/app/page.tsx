import { VaultList } from "@/components/VaultList";
import { MintSearch } from "@/components/MintSearch";
import { HomeStats } from "@/components/HomeStats";

export default function Home() {
  return (
    <div className="space-y-14 pt-10">
      <section className="max-w-3xl space-y-6">
        <h1 className="text-5xl font-black leading-[1.05] tracking-tight md:text-7xl">
          A SOL floor for <span className="text-lime-300">any</span> Solana token.
        </h1>
        <p className="text-lg text-neutral-400">
          Anyone can back a token with SOL. Holders can redeem at the floor any time, or borrow up to 90% of it with no
          interest and no liquidations. The floor only goes up.
        </p>
        <MintSearch />
      </section>
      <HomeStats />
      <VaultList />
    </div>
  );
}
