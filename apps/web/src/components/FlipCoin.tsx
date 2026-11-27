"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";

export const SPIN_MS = 1100;

export interface CoinPools { memes: readonly string[]; stocks: readonly string[]; cash: readonly string[] }
interface Coin { faces: [string, string]; step: number }

/**
 * Runs a group of coins as one board. Every `every` ms exactly one coin flips, in `order` (chosen so consecutive flips
 * are far apart). What it turns into depends on what's on screen:
 *  - a meme only ever turns into a stock, SOL or USDC (never another meme);
 *  - at most `maxMemes` memes and 2 SOL/USDC coins are visible at once;
 *  - no image appears twice on the board.
 */
export function useCoinBoard(initial: string[], order: number[], every: number, pools: CoinPools, maxMemes = 2, startDelay = 1200) {
  const [coins, setCoins] = useState<Coin[]>(() => initial.map((img) => ({ faces: [img, img], step: 0 })));
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let n = 0, seed = 1234567, iv: ReturnType<typeof setInterval> | undefined;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
    const tick = () => {
      const who = order[n++ % order.length];
      setCoins((cs) => {
        const shown = cs.map((c) => c.faces[c.step % 2]);
        const cur = shown[who];
        const others = shown.filter((_, i) => i !== who);
        const memesOnScreen = others.filter((x) => pools.memes.includes(x)).length;
        const cashOnScreen = others.filter((x) => pools.cash.includes(x)).length;
        const free = (xs: readonly string[]) => xs.filter((x) => x !== cur && !others.includes(x));
        let options: string[];
        if (pools.memes.includes(cur)) {
          options = [...free(pools.stocks), ...(cashOnScreen < 2 ? free(pools.cash) : [])];
        } else {
          const memeOk = memesOnScreen < maxMemes && rand() < 0.55;
          options = memeOk ? free(pools.memes) : [...free(pools.stocks), ...(cashOnScreen < 2 ? free(pools.cash) : [])];
          if (!options.length) options = free(pools.stocks);
        }
        if (!options.length) return cs;
        const next = pick(options);
        return cs.map((c, i) => {
          if (i !== who) return c;
          const faces: [string, string] = c.step % 2 === 0 ? [c.faces[0], next] : [next, c.faces[1]];
          return { faces, step: c.step + 1 };
        });
      });
    };
    const t = setTimeout(() => { tick(); iv = setInterval(tick, every); }, startDelay);
    return () => { clearTimeout(t); if (iv) clearInterval(iv); };
  }, [order, every, pools, maxMemes, startDelay]);
  return coins;
}

/** A coin that spins in 3D each time `step` goes up; the hidden face already holds the next image. */
export function FlipCoin({ faces, step, className = "" }: { faces: [string, string]; step: number; className?: string }) {
  const face = "absolute inset-0 rounded-full bg-white ring-4 ring-white [backface-visibility:hidden] shadow-[0_18px_40px_-14px_rgb(40_35_55/0.45)]";
  return (
    <div className={`aspect-square [perspective:1000px] ${className}`}>
      <div className="relative h-full w-full [transform-style:preserve-3d]"
        style={{ transform: `rotateY(${step * 180}deg)`, transition: `transform ${SPIN_MS}ms cubic-bezier(0.45, 0, 0.2, 1)` }}>
        <img src={faces[0]} alt="" className={`${face} object-cover`} />
        <img src={faces[1]} alt="" className={`${face} object-cover [transform:rotateY(180deg)]`} />
      </div>
    </div>
  );
}
