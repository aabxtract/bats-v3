import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { IS_DEVNET } from "@/lib/env";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://usebats.xyz";
const DESCRIPTION = "Back any Solana token with SOL. Redeem at the floor any time, or borrow against it with no interest and no liquidations.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "BATS — a SOL floor for any Solana token", template: "%s · BATS" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "BATS", title: "BATS — a SOL floor for any Solana token", description: DESCRIPTION, url: SITE },
  twitter: { card: "summary", title: "BATS — a SOL floor for any Solana token", description: DESCRIPTION },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>
          {IS_DEVNET && (
            <div className="bg-amber-400 py-1 text-center text-xs font-semibold text-black">DEVNET — test tokens only</div>
          )}
          <Nav />
          <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-24">{children}</main>
          <footer className="mx-auto w-full max-w-6xl px-6 py-8 text-xs text-neutral-600">
            Unaudited. Vault backing is capped while the program proves itself. Floors on large-supply tokens start very small.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
