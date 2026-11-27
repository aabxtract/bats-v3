import type { Metadata } from "next";
import Link from "next/link";
import { LendEstimator } from "@/components/LendEstimator";

export const metadata: Metadata = { title: "Lend" };

const STEPS = [
  ["Deposit SOL into a pool.", "Each token gets its own lending pool. Pick the memes you believe in and deposit SOL."],
  ["Borrowers draw from it.", "Holders lock their tokens and borrow up to 90% of the floor value, the price the vault always pays."],
  ["You earn on every loan.", "A share of each loan's fee goes to the pool's lenders. Withdraw anything that isn't lent out, any time."],
];

const SAFETY = [
  ["Every loan is over-backed", "A loan is at most 90% of what its collateral is worth at the floor, and the floor never falls."],
  ["Unpaid loans repay the pool", "If a loan expires, its collateral is cashed out at the floor, which covers the loan in full."],
  ["No price oracle, no liquidations", "Loans are valued against SOL held on-chain, not a market price that can be manipulated."],
];

export default function LendPage() {
  return (
    <div className="space-y-24 pb-10 pt-12 md:space-y-32 md:pt-20">
      <section className="grid items-end gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-8">
          <span className="tag tag-blue">Lend</span>
          <h1 className="headline text-[clamp(2.5rem,5vw,4rem)]">
            Lend to meme holders. <span>Earn on every loan.</span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted">
            Lending pools let you put SOL to work behind the tokens you like. Borrowers pay a fee on every loan, and lenders
            take a share of it.
          </p>
        </div>
        <div className="rounded-[22px] border border-orange/25 bg-orange/5 p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-[#c4500c]"><span className="dot bg-orange" /> Being built</div>
          <p className="mt-2 text-muted">
            Lending pools open on devnet first, then mainnet. Until then, nothing on this page takes deposits, and backing a
            token&apos;s floor is a contribution that earns no yield.
          </p>
        </div>
      </section>

      <section className="space-y-10">
        <div>
          <div className="eyebrow">How it works</div>
          <h2 className="display mt-3 text-[clamp(30px,3.2vw,42px)]">Three steps, no surprises.</h2>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {STEPS.map(([h, b], i) => (
            <div key={h} data-reveal="" style={{ ["--d" as string]: `${i * 0.12}s` }} className="card-sand flex min-h-[260px] flex-col rounded-[22px] border p-7">
              <div className="eyebrow">0{i + 1} / 03</div>
              <div className="mt-auto text-xl font-medium tracking-[-0.025em] text-ink-2">{h}</div>
              <p className="mt-3 leading-relaxed text-[#6d6557]">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-10" data-reveal="">
        <div className="max-w-2xl">
          <div className="eyebrow">Estimate</div>
          <h2 className="display mt-3 text-[clamp(30px,3.2vw,42px)]">What could a pool earn?</h2>
          <p className="mt-3 text-lg text-muted">Move the sliders. Every assumption is written underneath.</p>
        </div>
        <LendEstimator />
      </section>

      <section className="grid gap-12 md:grid-cols-[.85fr_1.4fr] md:gap-20" data-reveal="">
        <div>
          <div className="eyebrow">Why lenders are covered</div>
          <h2 className="display mt-3 text-[clamp(30px,3.2vw,42px)]">The floor backs every loan.</h2>
          <p className="mt-4 text-muted">The same vault that guarantees holders a cash-out price protects the pool.</p>
        </div>
        <div className="divide-y divide-line border-y border-line">
          {SAFETY.map(([h, b]) => (
            <div key={h} className="py-6">
              <div className="text-lg font-medium tracking-[-0.02em]">{h}</div>
              <p className="mt-1.5 text-muted">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-[28px] bg-panel p-8 text-center md:p-14" data-reveal="">
        <h2 className="display text-[clamp(28px,3vw,40px)]">Borrowing is live now.</h2>
        <p className="mx-auto mt-3 max-w-md text-muted">Try the other side while pools are built: borrow against a token on devnet.</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-6">
          <Link href="/borrow" className="btn btn-auto h-12 px-7">Borrow <span aria-hidden>→</span></Link>
          <Link href="/docs#borrow" className="link-arrow">How loans work <span aria-hidden>→</span></Link>
        </div>
      </section>
    </div>
  );
}
