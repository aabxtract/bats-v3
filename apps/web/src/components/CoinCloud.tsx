"use client";
import { C } from "@/lib/coins";
import { FlipCoin, SPIN_MS, useFlipScheduler } from "./FlipCoin";

const MEMES = [C.bonk, C.popcat, C.pengu, C.moodeng];
const STOCKS = [C.nvdax, C.tslax, C.aaplx, C.spyx];
const CASH = [C.sol, C.usdc];
// One coin at a time: a slow spin, then a pause before the next coin (on the far side of the group) turns.
const EVERY = SPIN_MS + 2500;

/**
 * A 6-step cycle starting at `start`: memes and stocks alternate, walking through the whole set, and SOL/USDC appears
 * once, at a position that differs from coin to coin, so at most two coins ever show cash at the same moment.
 */
function cycleFor(start: string, i: number): string[] {
  const memes = MEMES as readonly string[], stocks = STOCKS as readonly string[];
  const out = [start];
  let meme = memes.includes(start);
  let m = memes.indexOf(start), st = stocks.indexOf(start);
  const cashAt = 1 + (i % 5);
  for (let j = 1; j < 6; j++) {
    if (j === cashAt) { out.push(CASH[i % 2]); continue; }
    meme = !meme;
    if (meme) { m = (m + 1 + (i % 3)) % 4; if (memes[m] === start) m = (m + 1) % 4; out.push(memes[m]); }
    else { st = (st + 1 + (i % 3)) % 4; if (stocks[st] === start) st = (st + 1) % 4; out.push(stocks[st]); }
  }
  return out;
}

// Flip order hops across the group so consecutive flips are never neighbours:
// top-left, bottom-right, top-right, bottom-left, centre, right, left, bottom.
const HERO_ORDER = [0, 7, 1, 5, 2, 4, 3, 6];
const HERO_CYCLES = [C.bonk, C.nvdax, C.popcat, C.tslax, C.pengu, C.spyx, C.moodeng, C.aaplx].map((c, i) => cycleFor(c, i));

const HERO = [
  { start: C.bonk, top: "6%", left: "14%", size: 96 },
  { start: C.nvdax, top: "2%", left: "60%", size: 78 },
  { start: C.popcat, top: "30%", left: "38%", size: 120 },
  { start: C.tslax, top: "34%", left: "2%", size: 70 },
  { start: C.pengu, top: "26%", left: "80%", size: 88 },
  { start: C.spyx, top: "66%", left: "16%", size: 82 },
  { start: C.moodeng, top: "70%", left: "56%", size: 100 },
  { start: C.aaplx, top: "62%", left: "86%", size: 64 },
];

/** Hero art (hidden on phones): meme coins and tokenized stocks flipping into each other, and now and then into SOL or USDC. */
export function CoinCloud() {
  const steps = useFlipScheduler(HERO.length, HERO_ORDER, EVERY);
  return (
    <div className="relative mx-auto hidden aspect-square w-full max-w-[520px] md:block" aria-hidden>
      <div className="bloom absolute inset-[18%] rounded-full bg-[radial-gradient(circle,rgb(31_91_255/0.22),transparent_65%)] blur-2xl" />
      <div className="bloom absolute bottom-[10%] right-[8%] h-[40%] w-[40%] rounded-full bg-[radial-gradient(circle,rgb(255_106_19/0.18),transparent_65%)] blur-2xl [animation-delay:-3s]" />
      {HERO.map((c, i) => (
        <div key={i} className="absolute" style={{ top: c.top, left: c.left, width: `${(c.size / 520) * 100}%` }}>
          <div className="floaty" style={{ animationDuration: `${6 + (i % 4)}s`, animationDelay: `${-i * 0.8}s` }}>
            <FlipCoin cycle={HERO_CYCLES[i]} step={steps[i]} className="w-full transition-transform duration-300 hover:scale-110" />
          </div>
        </div>
      ))}
    </div>
  );
}

// Closing call to action: coins spread around the section's edges, each tilted at its own angle.
const EDGE = [
  { start: C.pengu, cls: "left-[3%] top-[8%] w-16 md:w-20", tilt: -14 },
  { start: C.nvdax, cls: "left-[14%] bottom-[6%] w-12 md:w-16", tilt: 10 },
  { start: C.popcat, cls: "left-[24%] top-[2%] hidden w-10 md:block md:w-12", tilt: 18 },
  { start: C.aaplx, cls: "right-[4%] top-[10%] w-14 md:w-20", tilt: 12 },
  { start: C.moodeng, cls: "right-[15%] bottom-[4%] w-16 md:w-[72px]", tilt: -10 },
  { start: C.spyx, cls: "right-[26%] top-[0%] hidden w-10 md:block md:w-12", tilt: -20 },
];

// Alternate sides: left-top, right-bottom, left-bottom, right-top, left-middle, right-middle.
const EDGE_ORDER = [0, 4, 1, 3, 2, 5];
const EDGE_CYCLES = [C.pengu, C.nvdax, C.popcat, C.aaplx, C.moodeng, C.spyx].map((c, i) => cycleFor(c, i + 3));

export function EdgeCoins() {
  const steps = useFlipScheduler(EDGE.length, EDGE_ORDER, EVERY, 2500);
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {EDGE.map((c, i) => (
        <div key={i} className={`absolute ${c.cls}`} style={{ transform: `rotate(${c.tilt}deg)` }}>
          <div className="floaty" style={{ animationDuration: `${6.5 + (i % 3)}s`, animationDelay: `${-i * 1.1}s` }}>
            <FlipCoin cycle={EDGE_CYCLES[i]} step={steps[i]} className="w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
