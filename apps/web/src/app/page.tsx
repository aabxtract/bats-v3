/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { HomeStats } from "@/components/HomeStats";
import { Walkthrough } from "@/components/Walkthrough";
import { HeroChart } from "@/components/HeroChart";
import { FloorExplainer } from "@/components/FloorExplainer";
import { LendEstimator } from "@/components/LendEstimator";
import { PrivateCard } from "@/components/PrivateCard";

const BRANDS = [
  { name: "Solana", src: "/brands/solana.webp" },
  { name: "pump.fun", src: "/brands/pump.webp" },
  { name: "Meteora", src: "/brands/meteora.webp" },
  { name: "Helius Privacy Rings", src: "/brands/helius.svg" },
  { name: "Jupiter", src: "/brands/jupiter.webp" },
];

const FAQ = [
  ["What is a floor?", "The price you can always cash out at. Every BATS token has a vault of SOL behind it, and anyone holding the token can sell it back to the vault at the floor, any time, whatever the market does."],
  ["Can the floor go down?", "No. Every action either adds SOL, removes tokens, or pays out less than the floor. Try it yourself in the vault above."],
  ["What happens if I don't repay a loan?", "You keep what you borrowed. After the loan expires, its locked tokens are burned, which raises the floor for everyone else."],
  ["How do lenders earn?", "Lending pools are being built. Lenders will deposit SOL into a token's pool and earn a share of the fee on every loan it funds. Unpaid loans are covered by cashing the collateral out at the floor."],
  ["What does “private” mean here?", "Privacy runs on Helius Privacy Rings. Loans can pay out into a private balance, and you can back floors from one. The loan itself and trades stay public; what you do with the SOL afterwards doesn't."],
  ["Is it audited?", "Not yet. Each vault has a backing cap at launch, raised in steps. Read the risks in the docs first."],
];

function Section({ children, className = "", id }: { children: React.ReactNode; className?: string; id?: string }) {
  return <section id={id} data-reveal="" className={`py-24 md:py-36 ${className}`}>{children}</section>;
}
function Heading({ eyebrow, title, sub, className = "" }: { eyebrow: string; title: string; sub?: string; className?: string }) {
  return (
    <div className={`max-w-3xl ${className}`}>
      <div className="eyebrow text-[13px]">{eyebrow}</div>
      <h2 className="display mt-4 text-[clamp(34px,4vw,54px)]">{title}</h2>
      {sub && <p className="mt-5 text-lg leading-relaxed text-muted md:text-xl">{sub}</p>}
    </div>
  );
}

export default function Landing() {
  return (
    <div>
      {/* hero */}
      <section className="grid items-center gap-14 pb-24 pt-12 md:pt-20 lg:min-h-[min(calc(100vh-64px),880px)] lg:grid-cols-[1fr_1.05fr] lg:gap-16 lg:pb-28">
        <div className="focus-in">
          <span className="tag text-[13px]"><span className="dot dot-live" /> Live on devnet · mainnet soon</span>
          <h1 className="headline mt-7 text-[clamp(2.75rem,5.6vw,4.9rem)]">
            Borrow, lend and launch. <span>Privately, on Solana.</span>
          </h1>
          <p className="mt-7 max-w-[540px] text-lg leading-relaxed text-muted md:text-xl">
            Every BATS token has a floor: a price you can always cash out at, that only goes up. Borrow against it, lend
            behind it, or launch a meme with one built in.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-7">
            <Link href="/borrow" className="btn btn-auto h-14 px-8 text-base">Open app <span aria-hidden>→</span></Link>
            <Link href="/launch" className="link-arrow text-base">Launch a token <span aria-hidden>→</span></Link>
          </div>
          <div className="mt-12 grid max-w-[540px] grid-cols-3 gap-6 border-t border-line pt-8">
            {[["90%", "max loan to floor value"], ["0%", "interest, ever"], ["0", "liquidations"]].map(([a, b]) => (
              <div key={b}>
                <div className="text-3xl font-medium tracking-[-0.04em] num md:text-4xl">{a}</div>
                <div className="mt-1.5 text-sm text-muted">{b}</div>
              </div>
            ))}
          </div>
        </div>
        <HeroChart />
      </section>

      {/* built on */}
      <div className="py-6">
        <p className="text-center text-sm text-subtle">Built on and works with</p>
        <div className="relative mt-7 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
          <div className="marquee">
            {[...BRANDS, ...BRANDS, ...BRANDS, ...BRANDS].map((b, i) => (
              <span key={i} className="mx-5 flex shrink-0 items-center gap-3 rounded-full border border-line bg-white py-2.5 pl-2.5 pr-6 grayscale transition hover:grayscale-0 md:mx-7">
                <img src={b.src} alt="" className="h-9 w-9 rounded-full object-contain" />
                <span className="whitespace-nowrap text-[17px] font-medium tracking-[-0.02em] text-ink-2">{b.name}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* product window */}
      <Section>
        <Heading eyebrow="The app" title="One place for your memes to do more." sub="Find a token, see its floor, then trade it, borrow against it or back it. Privately if you want." />
        <div className="rise mt-14 md:mt-16" data-reveal=""><Walkthrough /></div>
      </Section>

      {/* floor explainer */}
      <Section id="floor">
        <Heading eyebrow="What's a floor?" title="A price that only goes up. Try to break it."
          sub="The floor is the SOL in a token's vault divided by its supply. Press the buttons: every action leaves it the same or higher." />
        <div className="mt-14 md:mt-16"><FloorExplainer /></div>
      </Section>

      {/* pillars */}
      <Section>
        <Heading eyebrow="Borrow · Lend · Launch" title="Built around one number." />
        <div className="mt-14 grid gap-6 md:mt-16 md:grid-cols-3">
          <Pillar href="/borrow" n="01" k="Borrow" title="Borrow against your memes." body="Lock tokens, get up to 90% of their floor value in SOL, USDC or stocks. No interest, no liquidations." cta="Borrow"><BorrowArt /></Pillar>
          <Pillar href="/lend" n="02" k="Lend" title="Earn on every loan." body="Deposit SOL into a token's lending pool and earn a share of each loan's fee. Being built: devnet first." cta="See lending"><LendArt /></Pillar>
          <Pillar href="/launch" n="03" k="Launch" title="Launch with a floor." body="Your token starts on a bonding curve with its vault built in. Part of every trade's fee flows into the floor." cta="Launch a token"><LaunchArt /></Pillar>
        </div>
      </Section>

      {/* private: dark band */}
      <section data-reveal="" className="relative left-1/2 w-screen -translate-x-1/2 overflow-hidden bg-night py-28 text-white md:py-40">
        <div className="mx-auto grid max-w-[1280px] items-center gap-16 px-5 md:px-8 lg:grid-cols-2 lg:px-12">
          <div>
            <div className="eyebrow text-[13px] text-white/40">Private</div>
            <h2 className="display mt-4 text-[clamp(34px,4vw,54px)]">Your loans. Your business.</h2>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-white/60 md:text-xl">
              BATS uses Helius Privacy Rings so the SOL from your loans, backing and creator payouts can move privately.
            </p>
            <ul className="mt-10 space-y-5">
              {[
                ["Private loans", "The loan pays straight into your private balance, in the same transaction."],
                ["Private backing", "Back any token's floor from your private balance."],
                ["Private creator payouts", "Launch fees and loan fees arrive privately, if you choose."],
              ].map(([h, b]) => (
                <li key={h} className="flex gap-4">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-orange" />
                  <span><span className="block text-lg font-medium">{h}</span><span className="mt-1 block text-white/55">{b}</span></span>
                </li>
              ))}
            </ul>
            <p className="mt-10 text-sm text-white/40">The loan itself and trades stay public. Stock payouts can&apos;t be private.</p>
          </div>
          <PrivateCard />
        </div>
      </section>

      {/* lend */}
      <Section>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <Heading eyebrow="Lend · being built" title="Put SOL behind the memes you believe in." sub="Lending pools fund loans and pay lenders a share of every fee. Here's the math, with every assumption shown." />
          <Link href="/lend" className="btn btn-ghost btn-auto h-12 px-6">How lending works <span aria-hidden>→</span></Link>
        </div>
        <div className="mt-14 md:mt-16"><LendEstimator /></div>
      </Section>

      {/* agents */}
      <Section>
        <div className="grid items-center gap-12 rounded-[32px] bg-panel p-8 md:p-14 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <span className="tag tag-orange text-[13px]">Coming soon</span>
            <h2 className="display mt-5 text-[clamp(32px,3.6vw,48px)]">Loans for AI agents.</h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">
              Agents that hold tokens will be able to borrow against them on their own: no forms, no oracle, no liquidation
              risk to manage. Just a floor and a loan.
            </p>
          </div>
          <pre className="overflow-x-auto rounded-[22px] bg-night p-6 text-[14px] leading-7 text-white/80 md:p-8 md:text-[15px]"><code>{`const loan = await bats.borrow({
  token: "PIP",
  collateral: 2_000_000,
  receive: "SOL",
  private: true,   // straight to a private balance
});

// → 0.094 SOL of value, no interest,
//   repay any time, never liquidated`}</code></pre>
        </div>
      </Section>

      {/* devnet */}
      <Section>
        <div className="grid gap-12 md:grid-cols-[.9fr_1.4fr] md:gap-20">
          <div>
            <span className="tag text-[13px]"><span className="dot dot-live" /> Devnet is live</span>
            <h2 className="display mt-5 text-[clamp(32px,3.6vw,48px)]">Try it before it&apos;s real.</h2>
            <p className="mt-5 max-w-sm text-lg text-muted">Borrow, trade, launch and go private with free test SOL.</p>
            <Link href="/borrow" className="btn btn-auto mt-9 h-12 px-7">Open the devnet app <span aria-hidden>→</span></Link>
          </div>
          <div className="space-y-6">
            <HomeStats />
            <ol className="divide-y divide-line rounded-[22px] border border-line bg-white">
              {[
                ["Switch your wallet to devnet", "Phantom, Solflare or Backpack: Settings → Developer → Devnet."],
                ["Get free devnet SOL", "From faucet.solana.com. It has no real value."],
                ["Open the app", "Borrow against a token, trade it, or launch your own."],
              ].map(([h, b], i) => (
                <li key={h} className="flex gap-5 p-6">
                  <span className="eyebrow pt-1">0{i + 1}</span>
                  <div><div className="text-[17px] font-medium">{h}</div><div className="mt-1 text-muted">{b}</div></div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </Section>

      {/* faq */}
      <Section className="grid gap-12 md:grid-cols-[.9fr_1.4fr] md:gap-20">
        <div>
          <h2 className="display text-[clamp(32px,3.6vw,48px)]">A few things to know.</h2>
          <p className="mt-4 text-lg text-muted">More in the <Link href="/docs" className="text-fg underline decoration-line underline-offset-4">docs</Link>.</p>
        </div>
        <div className="divide-y divide-line border-y border-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-lg font-medium tracking-[-0.02em] md:text-xl">
                {q}
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-muted transition-transform duration-300 group-open:rotate-45">+</span>
              </summary>
              <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      {/* closing */}
      <section data-reveal="" className="pb-20 pt-8 text-center md:pb-28">
        <h2 className="display mx-auto max-w-2xl text-[clamp(36px,4.4vw,60px)]">Make your memes worth more.</h2>
        <p className="mx-auto mt-5 max-w-md text-lg text-muted">Launch one with a floor, or borrow against one you already hold.</p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-7">
          <Link href="/launch" className="btn btn-orange btn-auto h-14 px-8 text-base">Launch a token <span aria-hidden>→</span></Link>
          <Link href="/borrow" className="btn btn-auto h-14 px-8 text-base">Open app <span aria-hidden>→</span></Link>
        </div>
      </section>
    </div>
  );
}

function Pillar({ href, n, k, title, body, cta, children }: { href: string; n: string; k: string; title: string; body: string; cta: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="card-sand group flex flex-col overflow-hidden rounded-[24px] border transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_30px_60px_-30px_rgb(40_35_55/0.4)]">
      <div className="h-[240px] border-b border-[#e7e1d7] p-6">{children}</div>
      <div className="flex flex-1 flex-col p-7">
        <div className="eyebrow">{n} / {k.toUpperCase()}</div>
        <h3 className="mt-4 text-[22px] font-medium tracking-[-0.03em] text-ink-2">{title}</h3>
        <p className="mt-3 flex-1 leading-relaxed text-[#6d6557]">{body}</p>
        <span className="link-arrow mt-6">{cta} <span aria-hidden>→</span></span>
      </div>
    </Link>
  );
}

function ArtCard({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col justify-center gap-3.5 rounded-2xl bg-white p-5 shadow-[0_14px_34px_-20px_rgb(40_35_55/0.35)] transition-transform duration-500 group-hover:scale-[1.02]">{children}</div>;
}
function BorrowArt() {
  return (
    <ArtCard>
      <div className="flex items-center gap-2.5 text-[15px]">
        <span className="rounded-full bg-frame px-3.5 py-1.5 font-medium num">2M PIP</span>
        <span className="text-subtle transition-transform duration-500 group-hover:translate-x-1">→</span>
        <span className="rounded-full bg-blue/10 px-3.5 py-1.5 font-medium text-blue num">0.094 SOL</span>
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-full bg-frame p-1 text-center text-xs">
        <span className="rounded-full bg-white py-1.5 font-medium shadow-sm">SOL</span><span className="py-1.5 text-muted">USDC</span><span className="py-1.5 text-muted">Stocks</span>
      </div>
      <div className="flex justify-between text-[13px] text-subtle"><span>Interest 0%</span><span>Liquidation never</span></div>
    </ArtCard>
  );
}
function LendArt() {
  return (
    <ArtCard>
      <div className="flex items-baseline justify-between"><span className="text-[13px] text-subtle">Pool · $PIP</span><span className="text-[15px] font-medium text-blue">+ loan fees</span></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-frame"><div className="h-full w-[55%] rounded-full bg-fg transition-[width] duration-700 group-hover:w-[70%]" /></div>
      <div className="flex justify-between text-[13px] text-subtle"><span>On loan</span><span>Available to withdraw</span></div>
    </ArtCard>
  );
}
function LaunchArt() {
  return (
    <ArtCard>
      <div className="flex items-center justify-between text-[15px]"><span className="text-subtle">Ticker</span><span className="font-medium">$PIP</span></div>
      <div className="text-[13px] text-subtle">Fees to the floor</div>
      <div className="relative h-2 rounded-full bg-frame">
        <div className="h-full w-1/2 rounded-full bg-orange transition-[width] duration-700 group-hover:w-[70%]" />
      </div>
      <div className="grid h-10 place-items-center rounded-full bg-fg text-sm font-medium text-white">Launch</div>
    </ArtCard>
  );
}
