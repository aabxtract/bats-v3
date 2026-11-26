"use client";
import { useEffect, useState } from "react";
import { INDEXER_URL } from "@/lib/indexer";
import { sol } from "@/lib/solana";

interface V { backing: string; debt: string }

/** Protocol totals from the indexer (hidden without it). */
export function HomeStats() {
  const [s, setS] = useState<{ backing: bigint; debt: bigint; vaults: number; loans: number } | null>(null);
  useEffect(() => {
    if (!INDEXER_URL) return;
    Promise.all([fetch(`${INDEXER_URL}/vaults`).then((r) => r.json()), fetch(`${INDEXER_URL}/health`).then((r) => r.json())])
      .then(([vs, h]: [V[], { loans: number }]) =>
        setS({
          backing: vs.reduce((a, v) => a + BigInt(v.backing), 0n),
          debt: vs.reduce((a, v) => a + BigInt(v.debt), 0n),
          vaults: vs.length,
          loans: h.loans,
        }),
      )
      .catch(() => {});
  }, []);
  if (!s) return null;
  const items = [
    ["SOL backing floors", `${sol(s.backing, 2)} SOL`],
    ["Tokens with a floor", String(s.vaults)],
    ["Open loans", String(s.loans)],
    ["SOL on loan", `${sol(s.debt, 2)} SOL`],
  ];
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {items.map(([k, v], i) => (
        <div key={k} className={`card card-flat border-3 ${i === 0 ? "bg-acid text-ink" : ""}`}>
          <div className={`label ${i === 0 ? "text-ink/70" : ""}`}>{k}</div>
          <div className="mt-2 font-mono text-2xl font-bold md:text-3xl">{v}</div>
        </div>
      ))}
    </div>
  );
}
