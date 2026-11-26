import type { Metadata } from "next";
import { Archivo_Black, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { TopStrip } from "@/components/TopStrip";
import { Footer } from "@/components/Footer";
import "./globals.css";

const display = Archivo_Black({ variable: "--font-display-face", weight: "400", subsets: ["latin"] });
const body = Space_Grotesk({ variable: "--font-body", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono-face", subsets: ["latin"] });

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://usebats.xyz";
const DESCRIPTION =
  "BATS gives any Solana token a SOL floor. Back it with SOL, redeem at the floor any time, or borrow against it with no interest and no liquidations.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "BATS — a SOL floor for any Solana token", template: "%s · BATS" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "BATS", title: "BATS — a SOL floor for any Solana token", description: DESCRIPTION, url: SITE },
  twitter: { card: "summary", title: "BATS — a SOL floor for any Solana token", description: DESCRIPTION },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable} h-full`}>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>
          <TopStrip />
          <Nav />
          <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-24 md:px-6">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
