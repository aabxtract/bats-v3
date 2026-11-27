"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";

export const SPIN_MS = 3000;

/**
 * Runs one group of coins: every `every` ms exactly one coin flips, following `order` (a sequence chosen so consecutive
 * flips are far apart). Returns each coin's flip count. Nothing moves when the user prefers reduced motion.
 */
export function useFlipScheduler(count: number, order: number[], every: number, startDelay = 1500) {
  const [steps, setSteps] = useState<number[]>(() => Array(count).fill(0));
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let n = 0, iv: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      const who = order[n++ % order.length];
      setSteps((s) => s.map((v, i) => (i === who ? v + 1 : v)));
    };
    const t = setTimeout(() => { tick(); iv = setInterval(tick, every); }, startDelay);
    return () => { clearTimeout(t); if (iv) clearInterval(iv); };
  }, [count, order, every, startDelay]);
  return steps;
}

/**
 * A coin that spins slowly in 3D to the next image in `cycle` each time `step` goes up. The face hidden mid-spin is
 * swapped first, so the change happens out of view.
 */
export function FlipCoin({ cycle, step, className = "" }: { cycle: string[]; step: number; className?: string }) {
  const at = (n: number) => cycle[((n % cycle.length) + cycle.length) % cycle.length];
  const front = step % 2 === 0 ? at(step) : at(step + 1);
  const back = step % 2 === 1 ? at(step) : at(step + 1);
  const face = "absolute inset-0 rounded-full bg-white ring-4 ring-white [backface-visibility:hidden] shadow-[0_18px_40px_-14px_rgb(40_35_55/0.45)]";
  return (
    <div className={`aspect-square [perspective:1000px] ${className}`}>
      <div className="relative h-full w-full [transform-style:preserve-3d]"
        style={{ transform: `rotateY(${step * 180}deg)`, transition: `transform ${SPIN_MS}ms cubic-bezier(0.65, 0, 0.35, 1)` }}>
        <img src={front} alt="" className={`${face} object-cover`} />
        <img src={back} alt="" className={`${face} object-cover [transform:rotateY(180deg)]`} />
      </div>
    </div>
  );
}
