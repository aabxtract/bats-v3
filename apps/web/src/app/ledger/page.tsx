"use client";
import { useEffect, useState } from "react";
import { FLOOR_PROGRAM } from "@bats/sdk";
import { accountUrl, rpc, short, sol, txUrl } from "@/lib/solana";
import { INDEXER_URL, events as fetchEvents, ledger as fetchLedger, type EventRow, type LedgerRow } from "@/lib/indexer";

interface Sig { signature: string; blockTime: number | null; err: unknown }

const JOB_LABEL: Record<string, string> = {
  route: "Fee routing", route_graduated: "Fee routing (DAMM v2)", payout: "Creator payout", settle: "Loan settled",
};

export default function LedgerPage() {
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [evs, setEvs] = useState<EventRow[] | null>(null);
  const [sigs, setSigs] = useState<Sig[] | null>(null);
  useEffect(() => {
    if (INDEXER_URL) {
      fetchLedger().then((r) => setRows(r ?? []));
      fetchEvents(100).then((r) => setEvs(r ?? []));
    } else {
      rpc.getSignaturesForAddress(FLOOR_PROGRAM, { limit: 100 }).send().then((r) =>
        setSigs(r.map((s) => ({ signature: s.signature, blockTime: s.blockTime === null ? null : Number(s.blockTime), err: s.err }))),
      );
    }
  }, []);

  return (
    <div className="max-w-4xl space-y-8 pt-10">
      <div className="space-y-3">
        <span className="tag text-blue">Ledger</span>
        <span className="tag tag-dark">Ledger</span>
        <h1 className="display text-[clamp(32px,3.6vw,46px)]">Public ledger</h1>
        <p className="text-muted">
          Every keeper action — fees routed into floors, creator payouts, expired loans settled — with its transaction. Program:{" "}
          <a className="font-mono underline" href={accountUrl(FLOOR_PROGRAM)} target="_blank">{short(FLOOR_PROGRAM)}</a>
        </p>
      </div>

      {INDEXER_URL ? (
        <>
          <section className="space-y-2">
            <h2 className="display text-2xl">Keeper actions</h2>
            {!rows ? <p className="text-subtle">Loading…</p> : rows.length === 0 ? <p className="text-subtle">No keeper actions yet.</p> : (
              <div className="card divide-y divide-line p-0">
                {rows.map((r) => (
                  <a key={r.id} href={txUrl(r.sig)} target="_blank" className="grid grid-cols-[1fr_auto] gap-2 px-5 py-3 text-sm hover:bg-soft">
                    <span>
                      <b>{JOB_LABEL[r.job] ?? r.job}</b>
                      {r.mint && <span className="ml-2 font-mono text-subtle">{short(r.mint)}</span>}
                      <span className="ml-2 text-muted">
                        {r.to_floor && `floor +${sol(BigInt(r.to_floor), 6)} SOL`}
                        {r.creator_held && Number(r.creator_held) > 0 && ` · creator +${sol(BigInt(r.creator_held), 6)}`}
                        {r.paid && r.job === "payout" && `${sol(BigInt(r.paid), 6)} SOL to ${short(r.creator ?? "")}`}
                        {r.burned && Number(r.burned) > 0 && ` · burned ${r.burned}`}
                      </span>
                    </span>
                    <span className="text-subtle">{new Date(r.at).toLocaleString()}</span>
                  </a>
                ))}
              </div>
            )}
          </section>
          <section className="space-y-2">
            <h2 className="display text-2xl">Floor activity</h2>
            {!evs ? <p className="text-subtle">Loading…</p> : (
              <div className="card divide-y divide-line p-0">
                {evs.map((e) => (
                  <a key={`${e.sig}-${e.kind}`} href={txUrl(e.sig)} target="_blank" className="flex justify-between px-5 py-3 text-sm hover:bg-soft">
                    <span className={e.ok ? "" : "text-danger"}>
                      <b className="capitalize">{e.kind.replace("_", " ")}</b>
                      {e.mint && <span className="ml-2 font-mono text-subtle">{short(e.mint)}</span>}
                      {e.kind === "back" && e.amount && <span className="ml-2 text-blue">+{sol(BigInt(e.amount), 6)} SOL</span>}
                    </span>
                    <span className="text-subtle">{e.block_time ? new Date(e.block_time * 1000).toLocaleString() : "—"}</span>
                  </a>
                ))}
              </div>
            )}
          </section>
        </>
      ) : !sigs ? (
        <p className="text-subtle">Loading…</p>
      ) : (
        <div className="card divide-y divide-line p-0">
          {sigs.map((s) => (
            <a key={s.signature} href={txUrl(s.signature)} target="_blank" className="flex justify-between px-5 py-3 font-mono text-sm hover:bg-soft">
              <span className={s.err ? "text-danger" : ""}>{short(s.signature)}{s.err ? " (failed)" : ""}</span>
              <span className="text-subtle">{s.blockTime ? new Date(s.blockTime * 1000).toLocaleString() : "—"}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
