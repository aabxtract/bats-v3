import type { Metadata } from "next";
import { Sora, Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { TopStrip } from "@/components/TopStrip";
import { Footer } from "@/components/Footer";
import "./globals.css";

const display = Sora({ variable: "--font-display-face", subsets: ["latin"] });
const body = Inter({ variable: "--font-body", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono-face", subsets: ["latin"] });

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://usebats.xyz";
const TITLE = "BATS — launch, trade and borrow privately on Solana";
const DESCRIPTION =
  "Launch, trade and borrow privately on Solana. BATS gives your memes a SOL floor, so they're worth more and do more.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: "%s · BATS" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "BATS", title: TITLE, description: DESCRIPTION, url: SITE },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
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
