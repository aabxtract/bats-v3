"use client";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSelectedWalletAccount, useSignAndSendTransaction } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { getBase58Decoder } from "@solana/kit";
import { CHAIN } from "@/lib/env";
import { txUrl } from "@/lib/solana";

const PRESETS = [30, 50, 80];

export function LaunchForm() {
  const [account] = useSelectedWalletAccount();
  return (
    <div className="card space-y-4">
      {account ? <Form account={account} /> : <p className="py-10 text-center text-neutral-500">Connect a wallet to launch.</p>}
    </div>
  );
}

function Form({ account }: { account: UiWalletAccount }) {
  const signAndSend = useSignAndSendTransaction(account, CHAIN);
  const sp = useSearchParams();
  const [name, setName] = useState((sp.get("name") ?? "").slice(0, 32));
  const [symbol, setSymbol] = useState((sp.get("symbol") ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 10));
  const [image, setImage] = useState("");
  const [pct, setPct] = useState(50);
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState<{ mint: string; sig: string }>();

  const valid = name.trim().length > 0 && /^[A-Za-z0-9]{1,10}$/.test(symbol) && pct >= 20 && pct <= 100;

  async function launch() {
    setBusy(true);
    setErr(undefined);
    try {
      const r = await fetch("/api/launch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ creator: account.address, name, symbol, image, floorBps: Math.round(pct * 100) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error([j.error, ...(j.problems ?? [])].join(": "));
      const tx = Uint8Array.from(atob(j.transaction), (c) => c.charCodeAt(0));
      const { signature } = await signAndSend({ transaction: tx });
      setDone({ mint: j.mint, sig: getBase58Decoder().decode(signature) });
    } catch (e) {
      setErr(String((e as Error)?.message ?? e).slice(0, 300));
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="space-y-4 py-4 text-center">
        <div className="text-4xl">🦇</div>
        <h2 className="text-2xl font-black">${symbol.toUpperCase()} is live</h2>
        <p className="text-sm text-neutral-400">Its floor vault exists from the first trade, with {pct}% of fees going to the floor.</p>
        <Link href={`/t/${done.mint}`} className="btn block">Open token page</Link>
        <a href={txUrl(done.sig)} target="_blank" className="text-xs text-neutral-500 underline">view transaction</a>
      </div>
    );

  return (
    <>
      <div className="space-y-1">
        <label className="label">Name</label>
        <input className="input" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} placeholder="Bats Coin" />
      </div>
      <div className="space-y-1">
        <label className="label">Ticker</label>
        <input className="input uppercase" maxLength={10} value={symbol} onChange={(e) => setSymbol(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} placeholder="BATS" />
      </div>
      <div className="space-y-1">
        <label className="label">Image URL (optional)</label>
        <input className="input text-sm" maxLength={120} value={image} onChange={(e) => setImage(e.target.value)} placeholder="https://…" />
      </div>
      <div className="space-y-2">
        <label className="label">Share of trading fees to the floor</label>
        <div className="grid grid-cols-4 gap-2">
          {PRESETS.map((p) => (
            <button key={p} onClick={() => { setPct(p); setCustom(false); }}
              className={`rounded-xl border py-3 font-mono ${!custom && pct === p ? "border-lime-300 bg-lime-300/10 text-lime-300" : "border-white/10"}`}>
              {p}%
            </button>
          ))}
          <button onClick={() => setCustom(true)} className={`rounded-xl border py-3 text-sm ${custom ? "border-lime-300 bg-lime-300/10 text-lime-300" : "border-white/10"}`}>
            Custom
          </button>
        </div>
        {custom && (
          <div>
            <input type="range" min={20} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full accent-lime-300" />
            <div className="text-right font-mono text-sm">{pct}%</div>
          </div>
        )}
        <p className="text-xs text-neutral-500">The rest of the fee share is yours. Minimum 20% to the floor.</p>
      </div>
      <button className="btn" disabled={!valid || busy} onClick={launch}>
        {busy ? "Confirm in wallet…" : `Launch $${symbol.toUpperCase() || "TOKEN"}`}
      </button>
      {err && <p className="text-xs text-red-400">{err}</p>}
    </>
  );
}
