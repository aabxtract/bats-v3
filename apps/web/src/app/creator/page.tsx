"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSelectedWalletAccount } from "@solana/react";
import { listVaults, short, sol, type VaultListing } from "@/lib/solana";
import { INDEXER_URL, creator as fetchCreator } from "@/lib/indexer";
import { PrivacyProvider } from "@/components/Privacy";
import { PayoutPreference } from "@/components/PayoutPreference";

export default function CreatorPage() {
  const [account] = useSelectedWalletAccount();
  const [mine, setMine] = useState<VaultListing[] | null>(null);
  const [owed, setOwed] = useState<bigint | null>(null);
  useEffect(() => {
    if (!account) return;
    listVaults().then((vs) => setMine(vs.filter((v) => v.state.creator === account.address)));
    fetchCreator(account.address).then((r) => setOwed(r ? BigInt(r.owedLamports) : null));
  }, [account]);

  return (
    <div className="max-w-3xl space-y-6 pb-10 pt-8 md:pt-12">
      <div>
        <h1 className="text-[28px] font-medium tracking-[-0.03em]">Creators</h1>
        <p className="mt-1.5 text-sm text-subtle">Your tokens, your fee share and how it&apos;s paid. <Link href="/docs#creators" className="underline decoration-line underline-offset-4">How creators earn</Link></p>
      </div>
      {!account ? (
        <p className="text-subtle">Connect your wallet to see the tokens you&apos;re the recorded creator of.</p>
      ) : mine === null ? (
        <p className="text-subtle">Loading…</p>
      ) : mine.length === 0 ? (
        <p className="text-subtle">
          {short(account.address)} isn&apos;t the recorded creator of any vault. Launch through BATS, or ask BATS to record your wallet for a token you created.
        </p>
      ) : (
        <div className="grid gap-3">
          {mine.map((v) => (
            <Link key={v.vault} href={`/t/${v.state.mint}`} className="card flex justify-between">
              <span className="truncate">{v.state.mint}</span>
              <span className="text-subtle">{v.state.floorBps ? `launchpad · ${v.state.floorBps / 100}% to floor` : "attached"}</span>
            </Link>
          ))}
        </div>
      )}
      {account && owed !== null && (
        <div className="card card-glow flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="label">Fee share held for you</div>
            <div className="mt-1 text-3xl font-medium tracking-[-0.03em] num">{sol(owed, 6)} <span className="text-lg text-subtle">SOL</span></div>
          </div>
          <p className="max-w-xs text-right text-xs text-subtle">Paid to your wallet automatically once it reaches 0.01 SOL. Every payout is an on-chain transaction you can check.</p>
        </div>
      )}
      {account && (
        <PrivacyProvider account={account}>
          <PayoutPreference account={account} />
        </PrivacyProvider>
      )}
      {!INDEXER_URL && <p className="text-xs text-subtle">Fee-share balances appear when the indexer is connected.</p>}
    </div>
  );
}
