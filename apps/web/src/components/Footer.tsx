import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t-3 border-paper bg-slab">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-10 md:grid-cols-[1.5fr_1fr_1fr] md:px-6">
        <div className="space-y-3">
          <div className="display text-3xl">BATS<span className="text-acid">.</span></div>
          <p className="max-w-sm text-sm text-dim">
            A SOL floor for any Solana token. Floors only go up. Loans never liquidate.
          </p>
          <p className="max-w-sm text-xs text-faint">
            The program is unaudited. Backing is capped per vault while it proves itself. Floors on large-supply tokens start
            very small. Nothing here is financial advice.
          </p>
        </div>
        <div className="space-y-2 text-sm">
          <div className="label">Product</div>
          <Link href="/app" className="block hover:text-acid">App</Link>
          <Link href="/launch" className="block hover:text-acid">Launch a token</Link>
          <Link href="/creator" className="block hover:text-acid">Creators</Link>
          <Link href="/ledger" className="block hover:text-acid">Public ledger</Link>
        </div>
        <div className="space-y-2 text-sm">
          <div className="label">Learn</div>
          <Link href="/docs" className="block hover:text-acid">Docs</Link>
          <Link href="/docs#how-the-floor-works" className="block hover:text-acid">How the floor works</Link>
          <Link href="/docs#risks" className="block hover:text-acid">Risks</Link>
          <a href="https://t.me/BATSpad_bot" target="_blank" className="block hover:text-acid">Telegram bot</a>
        </div>
      </div>
    </footer>
  );
}
