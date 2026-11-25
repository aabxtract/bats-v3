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
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/10 disabled:opacity-50"
      disabled={busy}
      onClick={async () => {
        const accounts = await connect();
        if (accounts[0]) setAccount(accounts[0]);
        onDone();
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={wallet.icon} alt="" className="h-6 w-6 rounded" />
      {wallet.name}
    </button>
  );
}

function Disconnect({ wallet }: { wallet: UiWallet }) {
  const [, setAccount] = useSelectedWalletAccount();
  const [, disconnect] = useDisconnect(wallet);
  return (
    <button className="w-full rounded-lg px-3 py-2 text-left hover:bg-white/10" onClick={async () => { await disconnect(); setAccount(undefined); }}>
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
      <button onClick={() => setOpen(!open)} className="rounded-full bg-lime-300 px-4 py-2 text-sm font-semibold text-black hover:bg-lime-200">
        {account ? short(account.address) : "Connect wallet"}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-60 rounded-xl border border-white/10 bg-neutral-900 p-2 shadow-xl">
          {account && current ? (
            <Disconnect wallet={current} />
          ) : wallets.length === 0 ? (
            <p className="p-3 text-sm text-neutral-400">No Solana wallet found. Install Phantom, Solflare or Backpack.</p>
          ) : (
            wallets.map((w) => <WalletOption key={w.name} wallet={w} onDone={() => setOpen(false)} />)
          )}
        </div>
      )}
    </div>
  );
}
