import { C } from "@/lib/coins";
import { FlipCoin } from "./FlipCoin";

// Each coin's cycle crosses types: meme -> stock -> SOL/USDC, stock -> meme -> SOL/USDC.
const HERO = [
  { cycle: [C.bonk, C.tslax, C.usdc], top: "6%", left: "14%", size: 96 },
  { cycle: [C.nvdax, C.pengu, C.sol], top: "2%", left: "60%", size: 78 },
  { cycle: [C.popcat, C.spyx, C.sol], top: "30%", left: "38%", size: 120 },
  { cycle: [C.tslax, C.moodeng, C.usdc], top: "34%", left: "2%", size: 70 },
  { cycle: [C.pengu, C.nvdax, C.usdc], top: "26%", left: "80%", size: 88 },
  { cycle: [C.spyx, C.bonk, C.sol], top: "66%", left: "16%", size: 82 },
  { cycle: [C.moodeng, C.aaplx, C.usdc], top: "70%", left: "56%", size: 100 },
  { cycle: [C.aaplx, C.popcat, C.sol], top: "62%", left: "86%", size: 64 },
];

/** Hero art: meme coins and tokenized stocks floating and flipping into each other, and into SOL and USDC. */
export function CoinCloud() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]" aria-hidden>
      <div className="bloom absolute inset-[18%] rounded-full bg-[radial-gradient(circle,rgb(31_91_255/0.22),transparent_65%)] blur-2xl" />
      <div className="bloom absolute bottom-[10%] right-[8%] h-[40%] w-[40%] rounded-full bg-[radial-gradient(circle,rgb(255_106_19/0.18),transparent_65%)] blur-2xl [animation-delay:-3s]" />
      {HERO.map((c, i) => (
        <div key={i} className="absolute" style={{ top: c.top, left: c.left, width: `${(c.size / 520) * 100}%` }}>
          <div className="floaty" style={{ animationDuration: `${6 + (i % 4)}s`, animationDelay: `${-i * 0.8}s` }}>
            <FlipCoin cycle={c.cycle} every={7500} offset={i * 900} className="w-full transition-transform duration-300 hover:scale-110" />
          </div>
        </div>
      ))}
    </div>
  );
}

// Closing call to action: coins spread around the section's edges, each tilted at its own angle.
const EDGE = [
  { cycle: [C.pengu, C.spyx, C.sol], cls: "left-[3%] top-[8%] w-16 md:w-20", tilt: -14 },
  { cycle: [C.nvdax, C.bonk, C.usdc], cls: "left-[14%] bottom-[6%] w-12 md:w-16", tilt: 10 },
  { cycle: [C.popcat, C.tslax, C.sol], cls: "left-[24%] top-[2%] hidden w-10 md:block md:w-12", tilt: 18 },
  { cycle: [C.aaplx, C.moodeng, C.usdc], cls: "right-[4%] top-[10%] w-14 md:w-20", tilt: 12 },
  { cycle: [C.moodeng, C.nvdax, C.sol], cls: "right-[15%] bottom-[4%] w-16 md:w-[72px]", tilt: -10 },
  { cycle: [C.spyx, C.pengu, C.usdc], cls: "right-[26%] top-[0%] hidden w-10 md:block md:w-12", tilt: -20 },
];

export function EdgeCoins() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {EDGE.map((c, i) => (
        <div key={i} className={`absolute ${c.cls}`} style={{ transform: `rotate(${c.tilt}deg)` }}>
          <div className="floaty" style={{ animationDuration: `${6.5 + (i % 3)}s`, animationDelay: `${-i * 1.1}s` }}>
            <FlipCoin cycle={c.cycle} every={5000} offset={i * 700} className="w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
