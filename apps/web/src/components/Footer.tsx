import Link from "next/link";
import { Logo } from "./Nav";

export function Footer() {
  return (
    <footer className="bg-night text-white">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.6fr_1fr_1fr] md:px-6">
        <div className="space-y-4">
          <span className="[&_.display]:text-white"><Logo /></span>
          <p className="max-w-sm text-sm text-white/70">Launch, trade and borrow privately on Solana. Make your memes worth more and do more.</p>
          <p className="max-w-sm text-xs text-white/40">
            The program is unaudited; backing is capped per vault while it proves itself. Floors on large-supply tokens start
            small. Nothing here is financial advice.
          </p>
        </div>
        <div className="space-y-2.5 text-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/40">Product</div>
          <Link href="/app" className="block text-white/80 hover:text-white">Tokens</Link>
          <Link href="/launch" className="block text-white/80 hover:text-white">Launch a token</Link>
          <Link href="/creator" className="block text-white/80 hover:text-white">Creators</Link>
          <Link href="/ledger" className="block text-white/80 hover:text-white">Public ledger</Link>
        </div>
        <div className="space-y-2.5 text-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/40">Learn</div>
          <Link href="/docs" className="block text-white/80 hover:text-white">Docs</Link>
          <Link href="/docs#how-the-floor-works" className="block text-white/80 hover:text-white">How the floor works</Link>
          <Link href="/docs#privacy" className="block text-white/80 hover:text-white">Privacy</Link>
          <a href="https://t.me/BATSpad_bot" target="_blank" className="block text-white/80 hover:text-white">Telegram bot</a>
        </div>
      </div>
    </footer>
  );
}
