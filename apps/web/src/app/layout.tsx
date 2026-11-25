import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import { WalletButton } from "@/components/WalletButton";
import { IS_DEVNET } from "@/lib/env";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "BATS — a SOL floor for any Solana token",
  description: "Back any token with SOL, redeem at the floor, and borrow against it with no liquidations.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>
          {IS_DEVNET && (
            <div className="bg-amber-400 py-1 text-center text-xs font-semibold text-black">DEVNET — test tokens only</div>
          )}
          <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
            <Link href="/" className="text-xl font-black tracking-tight">
              BATS<span className="text-lime-300">.</span>
            </Link>
            <nav className="flex items-center gap-6 text-sm text-neutral-400">
              <Link href="/launch" className="hover:text-white">Launch</Link>
              <Link href="/creator" className="hover:text-white">Creators</Link>
              <Link href="/ledger" className="hover:text-white">Ledger</Link>
              <WalletButton />
            </nav>
          </header>
          <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-24">{children}</main>
          <footer className="mx-auto w-full max-w-6xl px-6 py-8 text-xs text-neutral-600">
            Unaudited. Vault backing is capped while the program proves itself. Floors on large-supply tokens start very small.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
