import Link from "next/link";
import { HomeStats } from "@/components/HomeStats";
import { Walkthrough } from "@/components/Walkthrough";
import { BatMark } from "@/components/Nav";

const BUILT_WITH = ["Solana", "Meteora", "Jupiter", "Helius Privacy Rings", "Pinocchio", "Cloudflare"];

const FAQ = [
  ["What is BATS?", "A launchpad and floor protocol on Solana. Every BATS token has a vault of SOL behind it: holders can cash out at the floor any time, or borrow against it without liquidations."],
  ["What does “private” mean here?", "Privacy runs on Helius Privacy Rings. You can send a loan straight into a private balance and back floors from one, so what happens to that SOL afterwards stays private. The loan itself and trades stay public."],
  ["Can the floor go down?", "No. Every action either adds SOL, removes tokens, or pays out less than the floor. A simulation test runs about 100,000 random actions through the program's math to check it."],
  ["What happens if I don't repay a loan?", "You keep the SOL. After the loan expires, anyone can settle it, which burns your locked tokens and raises the floor for everyone else."],
  ["What fees will I pay?", "2% when you redeem or borrow, part of which stays in the vault and lifts the floor. No interest on loans and no fee on trades."],
  ["Is it audited?", "Not yet. That's why each vault has a backing cap at launch, raised in steps. Read the risks in the docs first."],
];

function Section({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section data-reveal="" className={`py-20 md:py-28 ${className}`}>{children}</section>;
}

export default function Landing() {
  return (
    <div>
      {/* hero */}
      <section className="grid items-center gap-6 pb-10 pt-10 md:grid-cols-[1.08fr_1fr] md:pt-16">
        <div className="focus-in">
          <span className="tag"><span className="dot dot-live" /> Live on devnet · mainnet soon</span>
          <h1 className="headline mt-6 max-w-[600px]">
            Launch, trade and borrow. <span>Privately, on Solana.</span>
          </h1>
          <p className="mt-5 max-w-[470px] text-[17px] leading-relaxed text-muted">
            BATS gives your memes a SOL floor that only goes up, so they&apos;re worth more and do more.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <Link href="/app" className="btn btn-auto h-12 px-6">Launch app <span aria-hidden>→</span></Link>
            <Link href="/launch" className="link-arrow">Launch a token <span aria-hidden>→</span></Link>
          </div>
        </div>
        <Mascot />
      </section>

      <div data-reveal="" className="rise pb-6">
        <Walkthrough />
      </div>

      {/* built with */}
      <div className="relative mt-16 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_15%,#000_85%,transparent)]">
        <div className="marquee">
          {[...BUILT_WITH, ...BUILT_WITH, ...BUILT_WITH, ...BUILT_WITH].map((n, i) => (
            <span key={i} className="mx-8 whitespace-nowrap text-[15px] font-medium tracking-[-0.02em] text-[#a6a198]">{n}</span>
          ))}
        </div>
      </div>

      {/* foundations */}
      <Section>
        <p className="statement max-w-[960px]">
          Built for memes that want to last. <span>A launchpad, a market and a lender, working together around one number: the floor.</span>
        </p>
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          <Pillar n="01" k="Launch" title="Start with a floor." body="Your token goes out on a bonding curve with its floor vault created in the same transaction. A share of every trade's fee flows in.">
            <LaunchArt />
          </Pillar>
          <Pillar n="02" k="Trade" title="Trade on the real market." body="Buy and sell from the token page: on the curve, then on its locked pool after graduation. Any other token routes through Jupiter.">
            <TradeArt />
          </Pillar>
          <Pillar n="03" k="Borrow" title="Borrow, and keep it private." body="Borrow up to 90% of your tokens' floor value in SOL or USDC. No interest, no liquidations, straight to a private balance.">
            <BorrowArt />
          </Pillar>
        </div>
      </Section>

      {/* the floor */}
      <Section className="grid gap-12 md:grid-cols-[.85fr_1.4fr] md:gap-20">
        <div className="md:sticky md:top-28 md:self-start">
          <div className="eyebrow">Worth more</div>
          <h2 className="display mt-3 text-[clamp(30px,3vw,39px)]">A floor that only goes up.</h2>
          <p className="mt-4 max-w-sm text-muted">Every action leaves the floor where it was or higher. That&apos;s what makes a meme worth more than its chart.</p>
          <Link href="/docs#how-the-floor-works" className="link-arrow mt-6">How the floor works <span aria-hidden>→</span></Link>
        </div>
        <div className="space-y-4">
          <div className="card-sand rounded-[20px] border p-7 md:p-9">
            <div className="text-sm text-muted">floor per token</div>
            <div className="mt-4 font-mono text-lg md:text-2xl">
              <span className="text-blue">SOL in the vault</span> <span className="text-subtle">+</span> <span className="text-orange">SOL on loan</span>
              <div className="my-4 h-px bg-[#e2dcd0]" />
              <span>total token supply</span>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {[["Backing", "Anyone adds SOL. The floor rises for every holder."], ["Redeem", "Burn tokens for SOL at the floor, minus 2%. The fee stays in."], ["Settle", "Expired loans burn their collateral. Less supply, higher floor."]].map(([h, b]) => (
              <div key={h} className="card card-flat">
                <div className="font-medium">{h}</div>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* how borrowing works */}
      <Section>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="eyebrow">Do more</div>
            <h2 className="display mt-3 text-[clamp(30px,3vw,39px)]">Borrow in three steps.</h2>
            <p className="mt-3 text-muted">BATS shows you the numbers. You make the call.</p>
          </div>
          <Link href="/app" className="btn btn-auto h-11 px-5">Find a token <span aria-hidden>→</span></Link>
        </div>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            ["Pick a token.", "Open any token with a floor and see what it can lend: floor, backing and your limit."],
            ["Choose how you take it.", "SOL or USDC, to your wallet or to a private balance. Up to 90% of floor value."],
            ["Repay, or don't.", "Repay any time to unlock your tokens. Walk away and the floor keeps them."],
          ].map(([h, b], i) => (
            <div key={h} className="card-sand flex flex-col rounded-[20px] border p-6" data-reveal="" style={{ ["--d" as string]: `${i * 0.12}s` }}>
              <div className="eyebrow">0{i + 1} / 03</div>
              <div className="mt-10 text-lg font-medium tracking-[-0.025em] text-ink-2">{h}</div>
              <p className="mt-2 text-sm leading-relaxed text-[#6d6557]">{b}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* devnet */}
      <Section>
        <div className="rounded-[28px] bg-panel p-7 md:p-12">
          <div className="grid gap-10 md:grid-cols-[.85fr_1.4fr] md:gap-20">
            <div>
              <span className="tag"><span className="dot dot-live" /> Devnet is live</span>
              <h2 className="display mt-4 text-[clamp(30px,3vw,39px)]">Try it before it&apos;s real.</h2>
              <p className="mt-3 max-w-sm text-muted">Launch, trade, borrow and go private with free test SOL. Break it now so mainnet day is boring.</p>
              <Link href="/app" className="btn btn-auto mt-7 h-11 px-5">Open the devnet app <span aria-hidden>→</span></Link>
            </div>
            <div className="space-y-5">
              <HomeStats />
              <ol className="divide-y divide-line rounded-[18px] border border-line bg-white">
                {[
                  ["Switch your wallet to devnet", "Phantom, Solflare or Backpack: Settings → Developer → Devnet."],
                  ["Get free devnet SOL", "From faucet.solana.com. It has no real value."],
                  ["Open the app", "Trade a token, borrow against it, or launch your own."],
                ].map(([h, b], i) => (
                  <li key={h} className="flex gap-4 p-5">
                    <span className="eyebrow pt-0.5">0{i + 1}</span>
                    <div><div className="font-medium">{h}</div><div className="mt-0.5 text-sm text-muted">{b}</div></div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </Section>

      {/* faq */}
      <Section className="grid gap-10 md:grid-cols-[.85fr_1.4fr] md:gap-20">
        <div>
          <h2 className="display text-[clamp(30px,3vw,39px)]">A few things to know.</h2>
          <p className="mt-3 text-muted">Before you make your first move. More in the <Link href="/docs" className="text-fg underline decoration-line underline-offset-4">docs</Link>.</p>
        </div>
        <div className="divide-y divide-line border-y border-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[17px] font-medium tracking-[-0.02em]">
                {q}
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line text-muted transition-transform duration-300 group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      {/* closing */}
      <section data-reveal="" className="pb-12 pt-8 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-fg text-white shadow-[0_18px_40px_-16px_rgb(31_91_255/0.6)]"><BatMark className="h-8 w-8" /></div>
        <h2 className="display mx-auto mt-6 max-w-xl text-[clamp(32px,3.4vw,44px)]">Start with a token.</h2>
        <p className="mx-auto mt-3 max-w-md text-muted">Launch one with a floor, or give a floor to one you already hold.</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-6">
          <Link href="/launch" className="btn btn-auto h-12 px-6">Launch a token <span aria-hidden>→</span></Link>
          <Link href="/app" className="link-arrow">Explore tokens <span aria-hidden>→</span></Link>
        </div>
      </section>
    </div>
  );
}

function Mascot() {
  return (
    <div className="relative grid h-[260px] place-items-center md:h-[340px]">
      <div className="bloom absolute h-[240px] w-[300px] rounded-full bg-[radial-gradient(ellipse,rgb(31_91_255/0.22),transparent_68%)] blur-2xl" />
      <div className="bloom absolute ml-24 mt-20 h-[160px] w-[200px] rounded-full bg-[radial-gradient(ellipse,rgb(255_106_19/0.2),transparent_68%)] blur-2xl [animation-delay:-3s]" />
      <div className="absolute top-[78%] h-4 w-36 rounded-full bg-[#8c7b9b] opacity-[.14] blur-[9px]" />
      <div className="floaty relative">
        <div className="grid h-[170px] w-[170px] place-items-center rounded-[48px] bg-[linear-gradient(145deg,#2a2a28,#0c0c0b)] text-white shadow-[0_30px_60px_-20px_rgb(31_91_255/0.45),inset_0_1px_0_rgb(255_255_255/0.12)] md:h-[210px] md:w-[210px] md:rounded-[58px]">
          <BatMark className="h-24 w-24 md:h-28 md:w-28" />
        </div>
        <span className="absolute -left-10 top-6 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium shadow-sm">floor <span className="text-blue">↑ 12.4%</span></span>
        <span className="absolute -right-12 bottom-8 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium shadow-sm"><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-orange align-middle" />private</span>
      </div>
    </div>
  );
}

function Pillar({ n, k, title, body, children }: { n: string; k: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="card-sand flex flex-col overflow-hidden rounded-[20px] border">
      <div className="h-[190px] border-b border-[#e7e1d7] p-5">{children}</div>
      <div className="p-6">
        <div className="eyebrow">{n} / {k.toUpperCase()}</div>
        <h3 className="mt-3 text-lg font-medium tracking-[-0.025em] text-ink-2">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-[#6d6557]">{body}</p>
      </div>
    </div>
  );
}

function LaunchArt() {
  return (
    <div className="flex h-full flex-col justify-center gap-3 rounded-2xl bg-white p-4 shadow-[0_10px_30px_-18px_rgb(40_35_55/0.3)]">
      <div className="flex items-center justify-between text-xs"><span className="text-subtle">Ticker</span><span className="font-mono font-medium">$PIP</span></div>
      <div className="text-xs text-subtle">Fees to the floor</div>
      <div className="relative h-1.5 rounded-full bg-frame"><div className="h-full w-1/2 rounded-full bg-orange" /><span className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-orange bg-white" /></div>
      <div className="grid h-9 place-items-center rounded-full bg-fg text-xs font-medium text-white">Launch</div>
    </div>
  );
}

function TradeArt() {
  return (
    <div className="h-full rounded-2xl bg-white p-4 shadow-[0_10px_30px_-18px_rgb(40_35_55/0.3)]">
      <div className="flex justify-between text-[11px]"><span className="text-subtle">Price</span><span className="text-blue">Floor</span></div>
      <svg viewBox="0 0 200 90" className="mt-2 h-[110px] w-full" preserveAspectRatio="none" aria-hidden>
        <path d="M0 55 L18 40 L32 50 L48 22 L64 38 L80 18 L96 45 L112 30 L128 52 L146 26 L162 40 L180 14 L200 28" fill="none" stroke="#b9b4aa" strokeWidth="2" />
        <path d="M0 82 H40 V76 H90 V70 H130 V62 H170 V56 H200" fill="none" stroke="#1f5bff" strokeWidth="2.5" />
      </svg>
    </div>
  );
}

function BorrowArt() {
  return (
    <div className="flex h-full flex-col justify-center gap-3 rounded-2xl bg-white p-4 shadow-[0_10px_30px_-18px_rgb(40_35_55/0.3)]">
      <div className="flex items-center gap-2 text-sm">
        <span className="rounded-full bg-frame px-3 py-1 font-mono text-xs">2M PIP</span>
        <span className="text-subtle">→</span>
        <span className="rounded-full bg-blue/10 px-3 py-1 font-mono text-xs text-blue">0.094 SOL</span>
      </div>
      <div className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-xs">
        To private balance
        <span className="relative h-4 w-7 rounded-full bg-orange"><span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full bg-white" /></span>
      </div>
      <div className="flex justify-between text-[11px] text-subtle"><span>Interest 0%</span><span>Liquidation never</span></div>
    </div>
  );
}
