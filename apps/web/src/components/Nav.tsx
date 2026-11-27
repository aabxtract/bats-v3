"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletButton } from "./WalletButton";

const LINKS = [
  { href: "/app", label: "Tokens" },
  { href: "/launch", label: "Launch" },
  { href: "/creator", label: "Creators" },
  { href: "/ledger", label: "Ledger" },
  { href: "/docs", label: "Docs" },
];
const MARKETING = ["/", "/docs"];

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-blue text-white shadow-[0_6px_18px_-6px_rgb(31_91_255/0.8)]">
        <svg viewBox="0 0 64 64" className="h-6 w-6" aria-hidden>
          <path d="M8 26c6 0 9 3 10 7 2-4 5-6 9-6l5-7 5 7c4 0 7 2 9 6 1-4 4-7 10-7-3 6-3 13 0 19-6 0-10-2-12-6-2 3-5 5-12 5s-10-2-12-5c-2 4-6 6-12 6 3-6 3-13 0-19z" fill="currentColor" />
        </svg>
      </span>
      <span className="display text-xl">BATS</span>
    </span>
  );
}

export function Nav() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const marketing = MARKETING.includes(path);
  const active = (href: string) => path === href || path.startsWith(`${href}/`) || (href === "/app" && path.startsWith("/t/"));
  const link = (l: (typeof LINKS)[number]) => (
    <Link
      key={l.href}
      href={l.href}
      onClick={() => setOpen(false)}
      className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
        active(l.href) ? "bg-fg text-white" : "text-muted hover:bg-soft hover:text-fg"
      }`}
    >
      {l.label}
    </Link>
  );
  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-white/80 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3 md:px-6">
        <Link href="/" onClick={() => setOpen(false)}><Logo /></Link>
        <nav className="hidden items-center gap-1 lg:flex">{LINKS.map(link)}</nav>
        <div className="flex items-center gap-2">
          {marketing ? (
            <>
              <Link href="/launch" className="btn btn-orange btn-auto hidden px-4 py-2 text-sm sm:inline-flex">Launch a token</Link>
              <Link href="/app" className="btn btn-auto px-4 py-2 text-sm">Open app</Link>
            </>
          ) : (
            <WalletButton />
          )}
          <button
            className="grid h-10 w-10 place-items-center rounded-xl border border-line lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <span className="text-lg leading-none">{open ? "×" : "≡"}</span>
          </button>
        </div>
      </div>
      {open && <nav className="flex flex-col gap-1 border-t border-line bg-white px-5 py-3 lg:hidden">{LINKS.map(link)}</nav>}
    </header>
  );
}
