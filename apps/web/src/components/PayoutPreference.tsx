"use client";
import { useEffect, useState } from "react";
import { getBase58Decoder } from "@solana/kit";
import { useSignAndSendTransaction, useSignMessage } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { CHAIN } from "@/lib/env";
import { INDEXER_URL } from "@/lib/indexer";
import { payoutPrefMessage } from "@/lib/privacy";
import { usePrivacy } from "./Privacy";

/** Public or private creator payouts. Private = the keeper deposits your share into your Privacy Rings balance. */
export function PayoutPreference({ account }: { account: UiWalletAccount }) {
  const signMessage = useSignMessage(account);
  const signAndSend = useSignAndSendTransaction(account, CHAIN);
  const priv = usePrivacy();
  const [current, setCurrent] = useState<boolean | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!INDEXER_URL) return;
    fetch(`${INDEXER_URL}/creators/${account.address}`).then((r) => r.json()).then((j) => setCurrent(!!j.privatePayouts)).catch(() => setCurrent(false));
  }, [account.address]);

  async function choose(wantPrivate: boolean) {
    setErr(null);
    try {
      if (wantPrivate) {
        if (!priv) throw new Error("private mode unavailable");
        let session = priv.session;
        if (!session) {
          setStep("Sign the message that creates your private balance…");
          session = await priv.enable();
        }
        if (!session) throw new Error(priv.error ?? "private mode was not enabled");
        const reg = await session.registrationTx();
        if (reg) {
          setStep("Approve the one-time registration of your private address…");
          await signAndSend({ transaction: reg });
        }
      }
      setStep("Sign your payout choice…");
      const ts = Math.floor(Date.now() / 1000);
      const { signature } = await signMessage({ message: new TextEncoder().encode(payoutPrefMessage(account.address, wantPrivate, ts)) });
      const r = await fetch(`${INDEXER_URL}/creators/${account.address}/payout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ private: wantPrivate, ts, signature: getBase58Decoder().decode(signature) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "could not save");
      setCurrent(wantPrivate);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e).slice(0, 220));
    } finally {
      setStep(null);
    }
  }

  if (!INDEXER_URL) return null;
  return (
    <div className="card card-glow space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="label">Payouts</div>
          <div className="mt-1 font-semibold">{current === null ? "…" : current ? "Private (Privacy Rings)" : "Public (to your wallet)"}</div>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-full bg-frame p-1 text-sm">
          <button type="button" disabled={!!step || current === false} onClick={() => choose(false)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${current === false ? "bg-blue text-white" : "text-muted hover:bg-white"}`}>Public</button>
          <button type="button" disabled={!!step || current === true} onClick={() => choose(true)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${current === true ? "bg-orange text-white" : "text-muted hover:bg-white"}`}>Private</button>
        </div>
      </div>
      <p className="text-xs text-subtle">
        Private payouts land in your Helius Privacy Rings balance instead of your wallet. The payout itself (amount, that it
        happened) is public; where the SOL goes next is not. Paid hourly once you&apos;re owed 0.01 SOL.
      </p>
      {step && <p className="text-xs text-blue">{step}</p>}
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}
