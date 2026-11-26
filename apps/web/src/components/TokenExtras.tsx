"use client";
import { useEffect, useState } from "react";
import { INDEXER_URL, vaultDetail, type EventRow } from "@/lib/indexer";
import { short, sol, txUrl } from "@/lib/solana";

/** Loan status: active, expiring within a day, or expired (still repayable until a keeper settles it). */
export function LoanBadge({ expiresAt }: { expiresAt: number }) {
  const left = expiresAt - Date.now() / 1000;
  const [cls, text] =
    left < 0 ? ["bg-red-400/15 text-red-300", "Expired"]
    : left < 86_400 ? ["bg-amber-400/15 text-amber-300", `Expires in ${Math.max(1, Math.round(left / 3600))}h`]
    : ["bg-lime-300/15 text-lime-300", `${Math.round(left / 86_400)}d left`];
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{text}</span>;
}

/** Copy the page link (or open the native share sheet on phones). */
export function ShareButton({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="ml-auto rounded-full border border-white/10 px-4 py-2 text-sm text-neutral-300 hover:border-lime-300/50 hover:text-white"
      onClick={async () => {
        const url = window.location.href.split("?")[0];
        if (navigator.share) {
          await navigator.share({ title: `${title} on BATS`, url }).catch(() => {});
          return;
        }
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Link copied" : "Share"}
    </button>
  );
}

const LABEL: Record<string, string> = {
  attach: "Floor attached", launch: "Launched", back: "Backed", redeem: "Redeemed", borrow: "Borrowed",
  repay: "Repaid", extend: "Extended", settle: "Loan settled (collateral burned)", set_creator: "Creator recorded",
};

/** Recent floor activity for this token (from the indexer; hidden without it). */
export function Activity({ mint }: { mint: string }) {
  const [rows, setRows] = useState<EventRow[] | null>(null);
  useEffect(() => {
    if (INDEXER_URL) vaultDetail(mint).then((d) => setRows(d?.events ?? []));
  }, [mint]);
  if (!rows || rows.length === 0) return null;
  return (
    <div className="card p-0">
      <div className="label px-5 pt-4">Recent activity</div>
      <div className="mt-2 divide-y divide-white/5">
        {rows.slice(0, 8).map((e) => (
          <a key={`${e.sig}-${e.kind}`} href={txUrl(e.sig)} target="_blank" className="flex justify-between gap-3 px-5 py-2.5 text-sm hover:bg-white/5">
            <span className={e.ok ? "" : "text-red-400"}>
              {LABEL[e.kind] ?? e.kind}
              {e.kind === "back" && e.amount && <span className="ml-2 text-lime-300">+{sol(BigInt(e.amount), 4)} SOL</span>}
              {e.wallet && <span className="ml-2 font-mono text-xs text-neutral-500">{short(e.wallet)}</span>}
            </span>
            <span className="shrink-0 text-neutral-500">{e.block_time ? timeAgo(e.block_time) : "—"}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

function timeAgo(t: number) {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}
