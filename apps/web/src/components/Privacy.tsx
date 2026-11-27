"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { address, getBase58Decoder } from "@solana/kit";
import { useSignAndSendTransaction, useSignMessage } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { CHAIN } from "@/lib/env";
import { sol, txUrl } from "@/lib/solana";
import { derivationMessage, openSession, type PrivateSession } from "@/lib/privacy";

interface PrivacyState {
  session: PrivateSession | null;
  /** Private mode switched on (only possible with a session). */
  on: boolean;
  setOn: (b: boolean) => void;
  balance: bigint | null;
  refreshBalance: (signature?: string) => Promise<void>;
  /** Derive keys (one wallet signature) and open a session; returns it, or null if it failed (see error). */
  enable: () => Promise<PrivateSession | null>;
  busy: boolean;
  error: string | null;
}

const Ctx = createContext<PrivacyState | null>(null);
export const usePrivacy = () => useContext(Ctx);

export function PrivacyProvider({ account, children }: { account: UiWalletAccount; children: ReactNode }) {
  const signMessage = useSignMessage(account);
  const [session, setSession] = useState<PrivateSession | null>(null);
  const [on, setOn] = useState(false);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshBalance = useCallback(async (signature?: string) => {
    if (!session) return;
    await session.refresh(signature);
    setBalance(await session.balance());
  }, [session]);

  const enable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const owner = address(account.address);
      // One signature over the SDK's fixed derivation message: it becomes the seed of this wallet's private keys.
      const { signature } = await signMessage({ message: await derivationMessage(owner) });
      const s = await openSession(owner, new Uint8Array(signature));
      setSession(s);
      setOn(true);
      setBalance(await s.balance().catch(() => null));
      return s;
    } catch (e) {
      setError(explain(e));
      return null;
    } finally {
      setBusy(false);
    }
  }, [account.address, signMessage]);

  return <Ctx.Provider value={{ session, on, setOn, balance, refreshBalance, enable, busy, error }}>{children}</Ctx.Provider>;
}

function explain(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  if (/rejected|denied|cancel/i.test(m)) return "Signature request was declined.";
  if (/sign.*message|not supported|unsupported/i.test(m)) return "Your wallet can't sign the message private mode needs. Try another wallet.";
  return m.slice(0, 220);
}

/** Replaces the old "coming soon" checkbox: set up private mode, then switch it on/off and see the private balance. */
export function PrivacyBar() {
  const p = usePrivacy();
  if (!p) return null;
  if (!p.session) {
    return (
      <div className="space-y-2 border-t border-line pt-3">
        <button type="button" onClick={p.enable} disabled={p.busy} className="btn btn-ghost py-2 text-xs">
          {p.busy ? "Sign in wallet…" : "Enable private mode"}
        </button>
        <p className="text-xs text-subtle">
          Beta, via Helius Privacy Rings. Your wallet signs one message to create your private balance. Nothing is sent.
        </p>
        {p.error && <p className="text-xs text-danger">{p.error}</p>}
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
      <label className="flex cursor-pointer items-center gap-2 font-mono text-xs font-medium uppercase">
        <input type="checkbox" checked={p.on} onChange={(e) => p.setOn(e.target.checked)} className="h-4 w-4 accent-[#ff6a13]" />
        Private
      </label>
      <span className="font-mono text-xs text-muted">private balance: {p.balance === null ? "…" : `${sol(p.balance, 6)} SOL`}</span>
    </div>
  );
}

/** Sends an already-built transaction (bytes) from the privacy SDK through the wallet. */
export function RawSendButton({
  account, label, build, onDone, disabled, variant = "private",
}: { account: UiWalletAccount; label: string; build: () => Promise<Uint8Array>; onDone: (signature: string) => Promise<void>; disabled?: boolean; variant?: "private" | "primary" }) {
  const signAndSend = useSignAndSendTransaction(account, CHAIN);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string }>();
  return (
    <div className="space-y-2">
      <button
        className={variant === "private" ? "btn btn-hot" : "btn"}
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setMsg(undefined);
          try {
            const { signature } = await signAndSend({ transaction: await build() });
            const sig = getBase58Decoder().decode(signature);
            setMsg({ ok: true, text: "Confirmed", sig });
            await onDone(sig);
          } catch (e) {
            const m = String((e as Error)?.message ?? e);
            setMsg({ ok: false, text: /version|versioned|unsupported/i.test(m) ? `Your wallet may not support this transaction type yet: ${m.slice(0, 120)}` : m.slice(0, 220) });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Confirm in wallet…" : label}
      </button>
      {msg && (
        <p className={`text-xs ${msg.ok ? "text-blue" : "text-danger"}`}>
          {msg.text} {msg.sig && <a className="underline" href={txUrl(msg.sig)} target="_blank">view tx</a>}
        </p>
      )}
    </div>
  );
}
