"use client";
import { useEffect, useState } from "react";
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

export function BatMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <path d="M8 26c6 0 9 3 10 7 2-4 5-6 9-6l5-7 5 7c4 0 7 2 9 6 1-4 4-7 10-7-3 6-3 13 0 19-6 0-10-2-12-6-2 3-5 5-12 5s-10-2-12-5c-2 4-6 6-12 6 3-6 3-13 0-19z" fill="currentColor" />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className={`grid h-8 w-8 place-items-center rounded-[10px] ${light ? "bg-white text-fg" : "bg-fg text-white"}`}>
        <BatMark />
      </span>
      <span className={`text-[17px] font-semibold tracking-[-0.03em] ${light ? "text-white" : "text-fg"}`}>BATS</span>
    </span>
  );
}

export function Nav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const path = usePathname();
  const marketing = MARKETING.includes(path);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const active = (href: string) => path === href || path.startsWith(`${href}/`) || (href === "/app" && path.startsWith("/t/"));
  const link = (l: (typeof LINKS)[number]) => (
    <Link key={l.href} href={l.href} onClick={() => setOpen(false)}
      className={`text-sm transition-colors ${active(l.href) ? "text-fg" : "text-muted hover:text-fg"}`}>
      {l.label}
    </Link>
  );
  return (
    <header className={`sticky top-0 z-30 transition-[background-color,box-shadow] duration-300 ${scrolled || open ? "bg-panel/95 shadow-[inset_0_-1px_0_rgb(65_58_48/0.06)] backdrop-blur-md" : "bg-transparent"}`}>
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-6 px-5 md:px-8 lg:px-12">
        <div className="flex items-center gap-10">
          <Link href="/" onClick={() => setOpen(false)}><Logo /></Link>
          <nav className="hidden items-center gap-7 lg:flex">{LINKS.map(link)}</nav>
        </div>
        <div className="flex items-center gap-3">
          {marketing ? (
            <Link href="/app" className="btn btn-auto h-10 min-h-0 px-4 py-0 text-sm">Launch app <span aria-hidden>→</span></Link>
          ) : (
            <WalletButton />
          )}
          <button className="grid h-10 w-10 place-items-center rounded-full border border-line bg-white lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="text-base leading-none">{open ? "×" : "≡"}</span>
          </button>
        </div>
      </div>
      {open && <nav className="flex flex-col gap-4 px-5 pb-5 pt-2 lg:hidden">{LINKS.map(link)}</nav>}
    </header>
  );
}
