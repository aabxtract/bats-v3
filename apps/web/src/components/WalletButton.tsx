"use client";
import { useState } from "react";
import { useSelectedWalletAccount } from "@solana/react";
import { useConnect, useDisconnect, type UiWallet } from "@wallet-standard/react";
import { short } from "@/lib/solana";

function WalletOption({ wallet, onDone }: { wallet: UiWallet; onDone: () => void }) {
  const [, setAccount] = useSelectedWalletAccount();
  const [busy, connect] = useConnect(wallet);
  return (
    <button
      className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left font-medium hover:bg-panel disabled:opacity-50"
      disabled={busy}
      onClick={async () => {
        const accounts = await connect();
        if (accounts[0]) setAccount(accounts[0]);
        onDone();
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={wallet.icon} alt="" className="h-6 w-6" />
      {wallet.name}
    </button>
  );
}

function Disconnect({ wallet }: { wallet: UiWallet }) {
  const [, setAccount] = useSelectedWalletAccount();
  const [, disconnect] = useDisconnect(wallet);
  return (
    <button className="w-full rounded-xl px-3 py-2 text-left font-medium text-danger hover:bg-panel" onClick={async () => { await disconnect(); setAccount(undefined); }}>
      Disconnect
    </button>
  );
}

export function WalletButton() {
  const [account, , wallets] = useSelectedWalletAccount();
  const [open, setOpen] = useState(false);
  const current = account && wallets.find((w) => w.accounts.some((a) => a.address === account.address));
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="btn btn-auto h-10 min-h-0 px-4 py-0 text-sm">
        {account ? short(account.address) : "Connect wallet"}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-3 w-64 rounded-2xl border border-line bg-white p-2 shadow-[0_18px_48px_rgb(23_23_23/0.14)]">
          {account && current ? (
            <Disconnect wallet={current} />
          ) : wallets.length === 0 ? (
            <p className="p-3 text-sm text-muted">No Solana wallet found. Install Phantom, Solflare or Backpack, then reload.</p>
          ) : (
            wallets.map((w) => <WalletOption key={w.name} wallet={w} onDone={() => setOpen(false)} />)
          )}
        </div>
      )}
    </div>
  );
}
