/* eslint-disable @next/next/no-img-element */
// Hero art: meme coins and tokenized stocks floating, the kinds of tokens BATS gives a floor or pays loans out in.
const COINS = [
  { src: "/coins/bonk.webp", name: "BONK", top: "6%", left: "14%", size: 96, dur: 7, delay: 0 },
  { src: "/coins/nvdax.webp", name: "NVIDIA xStock", top: "2%", left: "60%", size: 78, dur: 8, delay: -2 },
  { src: "/coins/popcat.webp", name: "POPCAT", top: "30%", left: "38%", size: 120, dur: 6.5, delay: -1 },
  { src: "/coins/tslax.webp", name: "Tesla xStock", top: "34%", left: "2%", size: 70, dur: 7.5, delay: -3 },
  { src: "/coins/pengu.webp", name: "PENGU", top: "26%", left: "80%", size: 88, dur: 8.5, delay: -4 },
  { src: "/coins/spyx.webp", name: "S&P 500 xStock", top: "66%", left: "16%", size: 82, dur: 7, delay: -2.5 },
  { src: "/coins/moodeng.webp", name: "MOODENG", top: "70%", left: "56%", size: 100, dur: 6, delay: -1.5 },
  { src: "/coins/aaplx.webp", name: "Apple xStock", top: "62%", left: "86%", size: 64, dur: 9, delay: -5 },
];

export function CoinCloud() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]" aria-hidden>
      <div className="bloom absolute inset-[18%] rounded-full bg-[radial-gradient(circle,rgb(31_91_255/0.22),transparent_65%)] blur-2xl" />
      <div className="bloom absolute bottom-[10%] right-[8%] h-[40%] w-[40%] rounded-full bg-[radial-gradient(circle,rgb(255_106_19/0.18),transparent_65%)] blur-2xl [animation-delay:-3s]" />
      {COINS.map((c) => (
        <div key={c.name} className="group absolute" style={{ top: c.top, left: c.left, width: `${(c.size / 520) * 100}%` }}>
          <div className="floaty" style={{ animationDuration: `${c.dur}s`, animationDelay: `${c.delay}s` }}>
            <img src={c.src} alt="" title={c.name}
              className="aspect-square w-full rounded-full shadow-[0_18px_40px_-14px_rgb(40_35_55/0.45)] ring-4 ring-white transition-transform duration-300 group-hover:scale-110" />
          </div>
        </div>
      ))}
    </div>
  );
}
