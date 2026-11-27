"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { INDEXER_URL } from "@/lib/indexer";
import { sol } from "@/lib/solana";
import { TokenAvatar } from "./TokenAvatar";

export interface LiveToken { mint: string; symbol: string | null; name: string | null; image: string | null; backing: string; debt: string; floor_per_token: number; floor_bps: number }

export function useLiveTokens() {
  const [tokens, setTokens] = useState<LiveToken[] | null>(null);
  useEffect(() => {
    if (!INDEXER_URL) { setTokens([]); return; }
    fetch(`${INDEXER_URL}/vaults`).then((r) => r.json()).then((v: LiveToken[]) => setTokens(v)).catch(() => setTokens([]));
  }, []);
  return tokens;
}

// Positions for floating logos around the hero card (percent of the box).
const SPOTS = [
  { top: "2%", left: "8%", size: 64 }, { top: "6%", left: "70%", size: 56 }, { top: "38%", left: "-2%", size: 52 },
  { top: "44%", left: "84%", size: 68 }, { top: "78%", left: "10%", size: 58 }, { top: "82%", left: "66%", size: 50 },
];

/** Hero art: the live tokens' logos floating around a floor card for the top token. */
export function TokenCloud() {
  const tokens = useLiveTokens();
  const top = tokens?.[0];
  const floating = (tokens ?? []).slice(0, SPOTS.length);
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[460px]">
      <div className="glow-blue absolute inset-[12%] rounded-full" />
      <div className="glow-orange absolute bottom-[8%] right-[6%] h-40 w-40 rounded-full" />
      {floating.map((t, i) => (
        <Link key={t.mint} href={`/t/${t.mint}`} className="floaty absolute" style={{ top: SPOTS[i].top, left: SPOTS[i].left, animationDelay: `${i * 0.7}s` }}>
          <span className="block rounded-full bg-white p-1 shadow-[0_12px_30px_-12px_rgb(16_24_40/0.45)]">
            <TokenAvatar image={t.image} symbol={t.symbol} mint={t.mint} size={SPOTS[i].size} />
          </span>
        </Link>
      ))}
      <div className="absolute left-1/2 top-1/2 w-[72%] -translate-x-1/2 -translate-y-1/2">
        <div className="card card-glow space-y-4 p-5">
          {top ? (
            <>
              <div className="flex items-center gap-3">
                <TokenAvatar image={top.image} symbol={top.symbol} mint={top.mint} size={40} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{top.symbol ? `$${top.symbol}` : "Token"}</div>
                  <div className="truncate text-xs text-subtle">{top.name ?? top.mint}</div>
                </div>
                <span className="tag ml-auto">floor ↑</span>
              </div>
              <div>
                <div className="label">Floor per token</div>
                <div className="font-mono text-2xl font-semibold text-blue">{Number(top.floor_per_token).toPrecision(3)} SOL</div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-xl bg-soft p-2.5"><div className="label">Backing</div><div className="font-mono font-semibold">{sol(BigInt(top.backing), 4)} SOL</div></div>
                <div className="rounded-xl bg-soft p-2.5"><div className="label">On loan</div><div className="font-mono font-semibold">{sol(BigInt(top.debt), 4)} SOL</div></div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
                <span className="rounded-lg bg-blue/10 py-1.5 text-blue">Trade</span>
                <span className="rounded-lg bg-orange/10 py-1.5 text-orange">Borrow</span>
                <span className="rounded-lg bg-fg py-1.5 text-white">Private</span>
              </div>
            </>
          ) : (
            <div className="space-y-3 py-6 text-center">
              <div className="display text-2xl">Your meme here</div>
              <p className="text-sm text-muted">Launch a token and it gets a SOL floor from its first trade.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Infinite strip of live tokens with their logos. */
export function TokenTicker() {
  const tokens = useLiveTokens();
  if (!tokens || tokens.length === 0) return null;
  const row = [...tokens, ...tokens, ...tokens].slice(0, Math.max(12, tokens.length * 2));
  return (
    <div className="relative left-1/2 w-screen -translate-x-1/2 overflow-hidden border-y border-line bg-soft py-4">
      <div className="ticker">
        {[...row, ...row].map((t, i) => (
          <Link key={`${t.mint}-${i}`} href={`/t/${t.mint}`} className="mx-3 flex items-center gap-2.5 rounded-full bg-white py-1.5 pl-1.5 pr-4 shadow-sm ring-1 ring-line">
            <TokenAvatar image={t.image} symbol={t.symbol} mint={t.mint} size={28} />
            <span className="text-sm font-semibold">{t.symbol ? `$${t.symbol}` : t.mint.slice(0, 4)}</span>
            <span className="font-mono text-xs text-blue">{sol(BigInt(t.backing), 3)} SOL floor</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
