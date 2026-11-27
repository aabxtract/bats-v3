"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Scroll reveal: anything marked `data-reveal` starts visible (no JS = no hidden content).
 * Elements below the fold are softened to "pending", then focused in as they enter the viewport.
 */
export function Reveal() {
  const path = usePathname();
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).get("reveal") === "0") return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) { (e.target as HTMLElement).dataset.reveal = "shown"; io.unobserve(e.target); }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    for (const el of els) {
      if (el.getBoundingClientRect().top > window.innerHeight * 0.92) { el.dataset.reveal = "pending"; io.observe(el); }
      else el.dataset.reveal = "shown";
    }
    return () => io.disconnect();
  }, [path]);
  return null;
}
