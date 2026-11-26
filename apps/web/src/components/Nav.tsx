"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletButton } from "./WalletButton";

const LINKS = [
  { href: "/launch", label: "Launch" },
  { href: "/creator", label: "Creators" },
  { href: "/ledger", label: "Ledger" },
];

export function Nav() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const link = (l: (typeof LINKS)[number]) => (
    <Link
      key={l.href}
      href={l.href}
      onClick={() => setOpen(false)}
      className={path.startsWith(l.href) ? "text-white" : "hover:text-white"}
    >
      {l.label}
    </Link>
  );
  return (
    <header className="mx-auto w-full max-w-6xl px-6 py-5">
      <div className="flex items-center justify-between gap-4">
        <Link href="/" className="text-xl font-black tracking-tight">
          BATS<span className="text-lime-300">.</span>
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-neutral-400 md:flex">{LINKS.map(link)}</nav>
        <div className="flex items-center gap-3">
          <WalletButton />
          <button
            className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 md:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <span className="text-lg leading-none">{open ? "×" : "≡"}</span>
          </button>
        </div>
      </div>
      {open && <nav className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-4 text-neutral-300 md:hidden">{LINKS.map(link)}</nav>}
    </header>
  );
}
