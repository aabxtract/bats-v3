"use client";
import { SelectedWalletAccountContextProvider } from "@solana/react";
import type { UiWallet } from "@wallet-standard/react";
import { CHAIN } from "@/lib/env";

const KEY = "bats:wallet";
const stateSync = {
  getSelectedWallet: () => (typeof window === "undefined" ? null : localStorage.getItem(KEY)),
  storeSelectedWallet: (k: string) => localStorage.setItem(KEY, k),
  deleteSelectedWallet: () => localStorage.removeItem(KEY),
};
const filterWallets = (w: UiWallet) =>
  w.chains.includes(CHAIN) && w.features.includes("solana:signAndSendTransaction");

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SelectedWalletAccountContextProvider filterWallets={filterWallets} stateSync={stateSync}>
      {children}
    </SelectedWalletAccountContextProvider>
  );
}
