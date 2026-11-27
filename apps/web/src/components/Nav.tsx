"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletButton } from "./WalletButton";
import { IS_DEVNET } from "@/lib/env";

const LINKS = [
  { href: "/borrow", label: "Borrow" },
  { href: "/lend", label: "Lend" },
  { href: "/launch", label: "Launch" },
  // Devnet season: testers earn points toward launch rewards.
  ...(IS_DEVNET ? [{ href: "/points", label: "Points" }] : []),
];
const MARKETING = ["/", "/docs"];

export function BatMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="-9.5 0 545 545" className={className} aria-hidden>
      <path d="M0 0H392.5A133.5 133.5 0 0 1 526 133.5A133.5 133.5 0 0 1 392.5 267A133.5 133.5 0 0 1 259 133.5H248A133.5 133.5 0 0 1 115 267V278A133.5 133.5 0 0 1 248 411.5H259A133.5 133.5 0 0 1 392.5 278A133.5 133.5 0 0 1 526 411.5A133.5 133.5 0 0 1 392.5 545H0Z" fill="currentColor" />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className={`grid h-8 w-8 place-items-center rounded-[10px] ${light ? "bg-white text-fg" : "bg-fg text-white"}`}>
        <BatMark />
      </span>
      <span className={`font-brand text-[19px] font-normal leading-none tracking-[0.01em] ${light ? "text-white" : "text-fg"}`}>BATS</span>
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
  const active = (href: string) => path === href || path.startsWith(`${href}/`) || (href === "/borrow" && path.startsWith("/t/"));
  const link = (l: (typeof LINKS)[number]) => (
    <Link key={l.href} href={l.href} onClick={() => setOpen(false)}
      className={`text-[15px] transition-colors ${active(l.href) ? "font-medium text-fg" : "text-muted hover:text-fg"}`}>
      {l.label}
      {l.href === "/points" && <span className="ml-1.5 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-orange" />}
    </Link>
  );
  return (
    <header className={`sticky top-0 z-30 transition-[background-color,box-shadow] duration-300 ${scrolled || open ? "bg-panel/95 shadow-[inset_0_-1px_0_rgb(65_58_48/0.06)] backdrop-blur-md" : "bg-transparent"}`}>
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-6 px-5 md:px-8 lg:px-12">
        <div className="flex items-center gap-10">
          <Link href="/" onClick={() => setOpen(false)}><Logo /></Link>
          <nav className="hidden items-center gap-8 md:flex">{LINKS.map(link)}</nav>
        </div>
        <div className="flex items-center gap-3">
          {marketing ? (
            <Link href="/borrow" className="btn btn-auto h-10 min-h-0 px-5 py-0 text-sm">Open app <span aria-hidden>→</span></Link>
          ) : (
            <WalletButton />
          )}
          <button className="grid h-10 w-10 place-items-center rounded-full border border-line bg-white md:hidden"
            aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="text-base leading-none">{open ? "×" : "≡"}</span>
          </button>
        </div>
      </div>
      {open && <nav className="flex flex-col gap-4 px-5 pb-5 pt-2 md:hidden">{LINKS.map(link)}</nav>}
    </header>
  );
}
