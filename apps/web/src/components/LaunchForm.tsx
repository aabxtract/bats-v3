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
    <div className="card card-glow space-y-4">
      {account ? (
        <Form account={account} />
      ) : (
        <div className="space-y-4 py-4">
          <div className="display text-2xl">Ready to launch?</div>
          <p className="text-sm text-muted">Connect a wallet (top right) to name your token, upload its image and pick its floor share. Launching costs only network rent; there&apos;s no launch fee.</p>
          <p className="text-xs text-subtle">On devnet now: switch your wallet to devnet and use free test SOL.</p>
        </div>
      )}
    </div>
  );
}

function Form({ account }: { account: UiWalletAccount }) {
  const signAndSend = useSignAndSendTransaction(account, CHAIN);
  const sp = useSearchParams();
  const [name, setName] = useState((sp.get("name") ?? "").slice(0, 32));
  const [symbol, setSymbol] = useState((sp.get("symbol") ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 10));
  const [image, setImage] = useState("");
  const [preview, setPreview] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const [description, setDescription] = useState("");
  const [pct, setPct] = useState(50);
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState<{ mint: string; sig: string }>();

  const valid = name.trim().length > 0 && /^[A-Za-z0-9]{1,10}$/.test(symbol) && pct >= 20 && pct <= 100;

  async function upload(file: File | undefined) {
    if (!file) return;
    setErr(undefined);
    if (file.size > 1_000_000) return setErr("Image must be 1 MB or smaller");
    setPreview(URL.createObjectURL(file));
    setUploading(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const r = await fetch("/api/image", { method: "POST", body });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "upload failed");
      setImage(j.url);
    } catch (e) {
      setImage("");
      setPreview(undefined);
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setUploading(false);
    }
  }

  async function launch() {
    setBusy(true);
    setErr(undefined);
    try {
      const r = await fetch("/api/launch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ creator: account.address, name, symbol, image, description, floorBps: Math.round(pct * 100) }),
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
        <h2 className="text-2xl display">${symbol.toUpperCase()} is live</h2>
        <p className="text-sm text-muted">Its floor vault exists from the first trade, with {pct}% of fees going to the floor.</p>
        <Link href={`/t/${done.mint}`} className="btn block">Open token page</Link>
        <a href={txUrl(done.sig)} target="_blank" className="text-xs text-subtle underline">view transaction</a>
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
        <label className="label">Image (PNG, JPEG, GIF or WebP, up to 1 MB)</label>
        <label className="flex cursor-pointer items-center gap-4 border border-dashed border border-line p-3">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-14 w-14 object-cover" />
          ) : (
            <div className="grid h-14 w-14 place-items-center bg-soft text-2xl">🦇</div>
          )}
          <span className="text-sm text-muted">
            {uploading ? "Uploading…" : image ? "Uploaded. Click to change" : "Click to choose an image"}
          </span>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
      </div>
      <div className="space-y-1">
        <label className="label">Description (optional)</label>
        <textarea className="input min-h-20 text-sm" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this token about?" />
      </div>
      <div className="space-y-2">
        <label className="label">Share of trading fees to the floor</label>
        <div className="grid grid-cols-4 gap-2">
          {PRESETS.map((p) => (
            <button key={p} onClick={() => { setPct(p); setCustom(false); }}
              className={` border py-3 font-mono ${!custom && pct === p ? "border-blue bg-blue/10 text-blue" : "border-line"}`}>
              {p}%
            </button>
          ))}
          <button onClick={() => setCustom(true)} className={` border py-3 text-sm ${custom ? "border-blue bg-blue/10 text-blue" : "border-line"}`}>
            Custom
          </button>
        </div>
        {custom && (
          <div>
            <input type="range" min={20} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full accent-[#1f5bff]" />
            <div className="text-right font-mono text-sm">{pct}%</div>
          </div>
        )}
        <p className="text-xs text-subtle">The rest of the fee share is yours. Minimum 20% to the floor.</p>
      </div>
      <button className="btn" disabled={!valid || busy || uploading} onClick={launch}>
        {busy ? "Confirm in wallet…" : `Launch $${symbol.toUpperCase() || "TOKEN"}`}
      </button>
      {err && <p className="text-xs text-danger">{err}</p>}
    </>
  );
}
