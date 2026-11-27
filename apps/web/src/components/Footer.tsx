import Link from "next/link";
import { Logo } from "./Nav";

const COLS: [string, [string, string][]][] = [
  ["Product", [["Tokens", "/app"], ["Launch a token", "/launch"], ["Creators", "/creator"], ["Public ledger", "/ledger"]]],
  ["Learn", [["Docs", "/docs"], ["How the floor works", "/docs#how-the-floor-works"], ["Privacy", "/docs#privacy"], ["Risks", "/docs#risks"]]],
  ["Community", [["Telegram bot", "https://t.me/BATSpad_bot"]]],
];

export function Footer() {
  return (
    <footer className="bg-panel text-[#847a6d] shadow-[inset_0_1px_0_rgb(65_58_48/0.06)]">
      <div className="mx-auto grid w-full max-w-[1280px] gap-12 px-5 pb-10 pt-16 md:grid-cols-[1.3fr_2fr] md:px-8 lg:px-12">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed">Launch, trade and borrow privately on Solana. Memes that are worth more and do more.</p>
        </div>
        <nav className="grid grid-cols-3 gap-6">
          {COLS.map(([h, links]) => (
            <div key={h} className="space-y-3 text-sm">
              <div className="font-medium text-ink-2">{h}</div>
              {links.map(([l, href]) =>
                href.startsWith("http") ? (
                  <a key={l} href={href} target="_blank" className="block transition-colors hover:text-ink-2">{l}</a>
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
        <span className="max-w-xl">Unaudited. Backing is capped per vault while the program proves itself. Nothing here is financial advice.</span>
      </div>
    </footer>
  );
}
