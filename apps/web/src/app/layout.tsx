import type { Metadata } from "next";
import { Onest, Righteous } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { TopStrip } from "@/components/TopStrip";
import { Footer } from "@/components/Footer";
import { Reveal } from "@/components/Reveal";
import "./globals.css";

const body = Onest({ variable: "--font-body", subsets: ["latin"] });
const brand = Righteous({ variable: "--font-righteous", weight: "400", subsets: ["latin"] });

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://usebats.xyz";
const TITLE = "BATS — launch, trade and borrow privately on Solana";
const DESCRIPTION =
  "Launch, trade and borrow privately on Solana. BATS gives your memes a SOL floor, so they're worth more and do more.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: "%s · BATS" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "BATS", title: TITLE, description: DESCRIPTION, url: SITE },
  twitter: { card: "summary", site: "@bats_protocol", creator: "@bats_protocol", title: TITLE, description: DESCRIPTION },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${brand.variable} h-full`}>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>
          <TopStrip />
          <Nav />
          <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 pb-24 md:px-8 lg:px-12">{children}</main>
          <Reveal />
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
