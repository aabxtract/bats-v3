"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSelectedWalletAccount } from "@solana/react";
import { listVaults, short, type VaultListing } from "@/lib/solana";

export default function CreatorPage() {
  const [account] = useSelectedWalletAccount();
  const [mine, setMine] = useState<VaultListing[] | null>(null);
  useEffect(() => {
    if (!account) return;
    listVaults().then((vs) => setMine(vs.filter((v) => v.state.creator === account.address)));
  }, [account]);

  return (
    <div className="max-w-3xl space-y-6 pt-10">
      <h1 className="text-4xl font-black">Creators</h1>
      <div className="card space-y-3 text-neutral-400">
        <p>Creators earn from their token&apos;s floor in three ways:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li><b className="text-neutral-200">0.5% of every loan</b> taken against the token, paid to your wallet on-chain as the loan opens.</li>
          <li><b className="text-neutral-200">Your share of trading fees</b> on launchpad tokens, held as hSOL (earning staking yield) until you claim.</li>
          <li>Claims can be paid to your wallet or privately to a Helius ring balance.</li>
        </ol>
      </div>
      {!account ? (
        <p className="text-neutral-500">Connect your wallet to see the tokens you&apos;re the recorded creator of.</p>
      ) : mine === null ? (
        <p className="text-neutral-500">Loading…</p>
      ) : mine.length === 0 ? (
        <p className="text-neutral-500">
          {short(account.address)} isn&apos;t the recorded creator of any vault. Launch through BATS, or ask BATS to record your wallet for a token you created.
        </p>
      ) : (
        <div className="grid gap-3">
          {mine.map((v) => (
            <Link key={v.vault} href={`/t/${v.state.mint}`} className="card flex justify-between hover:border-lime-300/40">
              <span className="font-mono">{v.state.mint}</span>
              <span className="text-neutral-500">{v.state.floorBps ? `launchpad · ${v.state.floorBps / 100}% to floor` : "attached"}</span>
            </Link>
          ))}
        </div>
      )}
      <p className="text-xs text-neutral-600">Fee-share balances and claiming open when the keeper goes live.</p>
    </div>
  );
}
