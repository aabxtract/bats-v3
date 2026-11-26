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
      className="flex w-full items-center gap-3 border-2 border-transparent px-3 py-2 text-left font-bold hover:border-paper hover:bg-slab-2 disabled:opacity-50"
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
    <button className="w-full px-3 py-2 text-left font-bold text-blood hover:bg-slab-2" onClick={async () => { await disconnect(); setAccount(undefined); }}>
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
      <button onClick={() => setOpen(!open)} className="btn btn-auto py-2 font-mono text-xs">
        {account ? short(account.address) : "Connect wallet"}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-3 w-64 border-3 border-paper bg-slab p-2 shadow-[6px_6px_0_0_var(--color-acid)]">
          {account && current ? (
            <Disconnect wallet={current} />
          ) : wallets.length === 0 ? (
            <p className="p-3 text-sm text-dim">No Solana wallet found. Install Phantom, Solflare or Backpack, then reload.</p>
          ) : (
            wallets.map((w) => <WalletOption key={w.name} wallet={w} onDone={() => setOpen(false)} />)
          )}
        </div>
      )}
    </div>
  );
}
