"use client";
import { useEffect, useState } from "react";
import { FLOOR_PROGRAM } from "@bats/sdk";
import { accountUrl, rpc, short, txUrl } from "@/lib/solana";

interface Sig { signature: string; blockTime: number | null; err: unknown }

export default function LedgerPage() {
  const [sigs, setSigs] = useState<Sig[] | null>(null);
  useEffect(() => {
    rpc.getSignaturesForAddress(FLOOR_PROGRAM, { limit: 100 }).send().then((r) =>
      setSigs(r.map((s) => ({ signature: s.signature, blockTime: s.blockTime === null ? null : Number(s.blockTime), err: s.err }))),
    );
  }, []);
  return (
    <div className="max-w-3xl space-y-6 pt-10">
      <h1 className="text-4xl font-black">Public ledger</h1>
      <p className="text-neutral-400">
        Every transaction that touches the floor program, newest first. The keeper&apos;s fee routing and creator claims are listed
        here too. Program: <a className="font-mono underline" href={accountUrl(FLOOR_PROGRAM)} target="_blank">{short(FLOOR_PROGRAM)}</a>
      </p>
      {!sigs ? (
        <p className="text-neutral-500">Loading…</p>
      ) : (
        <div className="card divide-y divide-white/5 p-0">
          {sigs.map((s) => (
            <a key={s.signature} href={txUrl(s.signature)} target="_blank" className="flex justify-between px-5 py-3 font-mono text-sm hover:bg-white/5">
              <span className={s.err ? "text-red-400" : ""}>{short(s.signature)}{s.err ? " (failed)" : ""}</span>
              <span className="text-neutral-500">{s.blockTime ? new Date(s.blockTime * 1000).toLocaleString() : "—"}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
