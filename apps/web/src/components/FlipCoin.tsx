"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";


/**
 * A coin that spins in 3D every `every` ms and lands as the next image in `cycle`: memes turn into stocks, stocks into
 * memes, and both into SOL or USDC. The face that's hidden mid-spin is swapped first, so the change happens out of view.
 */
export function FlipCoin({ cycle, every = 4500, offset = 0, className = "" }: { cycle: string[]; every?: number; offset?: number; className?: string }) {
  const [k, setK] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || cycle.length < 2) return;
    let iv: ReturnType<typeof setInterval>;
    const t = setTimeout(() => {
      setK((n) => n + 1);
      iv = setInterval(() => setK((n) => n + 1), every);
    }, every / 2 + offset);
    return () => { clearTimeout(t); clearInterval(iv); };
  }, [cycle.length, every, offset]);

  const at = (n: number) => cycle[((n % cycle.length) + cycle.length) % cycle.length];
  const front = k % 2 === 0 ? at(k) : at(k + 1);
  const back = k % 2 === 1 ? at(k) : at(k + 1);
  const face = "absolute inset-0 rounded-full bg-white ring-4 ring-white [backface-visibility:hidden] shadow-[0_18px_40px_-14px_rgb(40_35_55/0.45)]";

  return (
    <div className={`aspect-square [perspective:900px] ${className}`}>
      <div className="relative h-full w-full transition-transform duration-[1100ms] ease-[cubic-bezier(0.45,0,0.2,1)] [transform-style:preserve-3d]"
        style={{ transform: `rotateY(${k * 180}deg)` }}>
        <img src={front} alt="" className={`${face} object-cover`} />
        <img src={back} alt="" className={`${face} object-cover [transform:rotateY(180deg)]`} />
      </div>
    </div>
  );
}
