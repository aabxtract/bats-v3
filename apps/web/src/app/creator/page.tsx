"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSelectedWalletAccount } from "@solana/react";
import { listVaults, short, sol, type VaultListing } from "@/lib/solana";
import { INDEXER_URL, creator as fetchCreator } from "@/lib/indexer";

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
    <div className="max-w-3xl space-y-6 pt-10">
      <h1 className="text-4xl font-black">Creators</h1>
      <div className="card space-y-3 text-neutral-400">
        <p>Creators earn from their token&apos;s floor in three ways:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li><b className="text-neutral-200">0.5% of every loan</b> taken against the token, paid to your wallet on-chain as the loan opens.</li>
          <li><b className="text-neutral-200">Your share of trading fees</b> on launchpad tokens, held by the BATS fee router and paid out automatically.</li>
          <li>Private payouts to a Helius ring balance are coming.</li>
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
      {account && owed !== null && (
        <div className="card flex items-center justify-between">
          <div>
            <div className="label">Fee share held for you</div>
            <div className="font-mono text-3xl text-lime-300">{sol(owed, 6)} SOL</div>
          </div>
          <p className="max-w-xs text-right text-xs text-neutral-500">Paid to your wallet automatically once it reaches 0.01 SOL. Every payout is on the public ledger.</p>
        </div>
      )}
      {!INDEXER_URL && <p className="text-xs text-neutral-600">Fee-share balances appear when the indexer is connected.</p>}
    </div>
  );
}
