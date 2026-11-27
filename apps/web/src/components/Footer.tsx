import Link from "next/link";
import { Logo } from "./Nav";
import { IS_DEVNET } from "@/lib/env";

const COLS: [string, [string, string][]][] = [
  ["Product", [["Borrow", "/borrow"], ["Lend", "/lend"], ["Launch a token", "/launch"], ["Creators", "/creator"], ...(IS_DEVNET ? [["Devnet points", "/points"] as [string, string]] : [])]],
  ["Docs", [["Documentation", "/docs"], ["How the floor works", "/docs#how-the-floor-works"], ["Privacy", "/docs#privacy"], ["Risks", "/docs#risks"]]],
  ["Community", [["X (Twitter)", "https://x.com/bats_protocol"], ["Telegram bot", "https://t.me/BATSpad_bot"]]],
];

export function Footer() {
  return (
    <footer className="bg-panel text-[#847a6d] shadow-[inset_0_1px_0_rgb(65_58_48/0.06)]">
      <div className="mx-auto grid w-full max-w-[1280px] gap-12 px-5 pb-10 pt-16 md:grid-cols-[1.3fr_2fr] md:px-8 lg:px-12">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed">Borrow, lend and launch privately on Solana. Memes that are worth more and do more.</p>
          <a href="https://x.com/bats_protocol" target="_blank" rel="noopener" aria-label="BATS on X"
            className="inline-grid h-9 w-9 place-items-center rounded-full bg-fg text-white transition-opacity hover:opacity-80">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
          </a>
        </div>
        <nav className="grid grid-cols-3 gap-6">
          {COLS.map(([h, links]) => (
            <div key={h} className="space-y-3 text-sm">
              <div className="font-medium text-ink-2">{h}</div>
              {links.map(([l, href]) =>
                href.startsWith("http") ? (
                  <a key={l} href={href} target="_blank" rel="noopener" className="block transition-colors hover:text-ink-2">{l}</a>
                ) : (
                  <Link key={l} href={href} className="block transition-colors hover:text-ink-2">{l}</Link>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 border-t border-line-2 px-5 py-6 text-xs md:px-8 lg:px-12">
        <span>© 2026 BATS · Built on Solana</span>
        <span className="max-w-xl">Backing is capped per vault while the program proves itself. Nothing here is financial advice.</span>
      </div>
    </footer>
  );
}
