import Link from "next/link";
import { HomeStats } from "@/components/HomeStats";

const TICKER = [
  "Floors only go up", "No liquidations", "Any Solana token", "2% fees, no interest", "Creators earn from loans",
  "Launch with a floor from trade one", "Every action on a public ledger",
];

const STEPS = [
  { n: "01", title: "Back it", body: "Anyone sends SOL to a token's floor vault. It can never be withdrawn — it only raises the floor for every holder.", shadow: "card-acid" },
  { n: "02", title: "The floor rises", body: "Floor = SOL in the vault ÷ tokens in existence. Redeems, loan fees and expired loans all push it higher. Nothing pushes it down.", shadow: "card-hot" },
  { n: "03", title: "Holders use it", body: "Redeem tokens for SOL at the floor any time, or lock them and borrow up to 90% of their floor value. No interest. No liquidation.", shadow: "card-sky" },
];

const FEATURES = [
  { tag: "Holders", title: "A price you can always exit at", body: "Burn tokens for SOL at the floor, minus 2%. Whatever the chart does, the floor is there." },
  { tag: "Holders", title: "Borrow without liquidation", body: "Lock tokens, get up to 90% of their floor value in SOL. Repay any time for your tokens back. If you don't, the tokens are burned and you keep the SOL." },
  { tag: "Communities", title: "Floor any existing token", body: "pump.fun, Meteora, Bags — attach a vault to any SPL or Token-2022 token with revoked authorities. No migration; it keeps trading where it trades." },
  { tag: "Launchers", title: "Launch with a floor", body: "New tokens go out on a Meteora bonding curve with their vault in the same transaction. A share of trading fees you choose flows into the floor." },
  { tag: "Creators", title: "Get paid by your floor", body: "Launchers keep the rest of the fee share and 0.5% of every loan taken against their token, paid out automatically." },
  { tag: "Beta", title: "Private loans", body: "Borrow straight into a Helius Privacy Rings balance, so what you do with the SOL next stays private. The loan itself is public." },
];

const MOVES = [
  ["Back", "SOL in", "Floor up"],
  ["Redeem", "Pays 98% of floor value, 1.5% stays", "Floor up"],
  ["Borrow", "Lends ≤ 90% of floor value, 1% fee stays", "Floor up"],
  ["Repay", "SOL back, debt cleared", "Unchanged"],
  ["Loan expires", "Collateral burned, debt written off", "Floor up"],
];

const FAQ = [
  ["Can the floor go down?", "No. Every instruction in the program either adds SOL, removes tokens, or pays out less than the floor. A simulation test runs about 100,000 random actions against the program's own math to check it."],
  ["Why is the floor so small on my token?", "The floor is SOL backing divided by total supply. On a 1-billion-supply token, 10 SOL of backing is a floor of 0.00000001 SOL each. What matters is the floor-to-price ratio and how fast it grows."],
  ["What happens if I don't repay a loan?", "Nothing bad for you: you keep the SOL you borrowed. Once it expires, anyone can settle it, which burns your locked tokens. That raises the floor for everyone else."],
  ["Is it audited?", "Not yet. That's why every vault has a backing cap at launch, raised in steps as the program proves itself. Read the risks in the docs before you put in more than you'd lose."],
  ["Is this live?", "On devnet, yes — use it now with free test SOL. Mainnet is coming soon."],
];

export default function Landing() {
  return (
    <div className="space-y-24 pt-10 md:pt-16">
      {/* hero */}
      <section className="grid items-center gap-10 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-7">
          <span className="tag text-acid">● Live on devnet · mainnet soon</span>
          <h1 className="display text-[3.2rem] sm:text-7xl lg:text-[5.4rem]">
            Every token
            <br />
            deserves a <span className="bg-acid px-2 text-ink">floor</span>.
          </h1>
          <p className="max-w-xl text-lg text-dim">
            BATS backs any Solana token with SOL. Holders can redeem at the floor any time, or borrow against it with no
            interest and no liquidations. The floor only ever goes up.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link href="/app" className="btn btn-auto px-6 py-3.5 text-base">Try it on devnet →</Link>
            <Link href="/docs" className="btn btn-ghost btn-auto px-6 py-3.5 text-base">Read the docs</Link>
          </div>
        </div>
        <div className="card card-acid space-y-4">
          <div className="flex items-center justify-between">
            <span className="label">What every action does</span>
            <span className="tag text-acid">floor</span>
          </div>
          <div className="divide-y-2 divide-slab-2">
            {MOVES.map(([a, how, fx]) => (
              <div key={a} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="font-bold">{a}</div>
                  <div className="text-xs text-faint">{how}</div>
                </div>
                <span className={`shrink-0 font-mono text-sm font-bold ${fx === "Floor up" ? "text-acid" : "text-dim"}`}>
                  {fx === "Floor up" ? "▲ up" : "— same"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ticker */}
      <div className="relative left-1/2 w-screen -translate-x-1/2 overflow-hidden border-y-3 border-paper bg-paper py-3 text-ink">
        <div className="ticker">
          {[...TICKER, ...TICKER].map((t, i) => (
            <span key={i} className="display mx-6 whitespace-nowrap text-xl">
              {t} <span className="text-hot">✦</span>
            </span>
          ))}
        </div>
      </div>

      {/* how it works */}
      <section className="space-y-8">
        <h2 className="display text-4xl md:text-5xl">How it works</h2>
        <div className="grid gap-6 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className={`card ${s.shadow} space-y-3`}>
              <div className="font-mono text-sm font-bold text-faint">{s.n}</div>
              <h3 className="display text-2xl">{s.title}</h3>
              <p className="text-dim">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* features */}
      <section className="space-y-8">
        <h2 className="display text-4xl md:text-5xl">Built for everyone<br className="hidden md:block" /> holding the bag</h2>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card space-y-3">
              <span className={`tag ${f.tag === "Beta" ? "text-hot" : "text-sky"}`}>{f.tag}</span>
              <h3 className="text-xl font-extrabold">{f.title}</h3>
              <p className="text-sm text-dim">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* math */}
      <section className="grid gap-8 lg:grid-cols-2">
        <div className="space-y-4">
          <h2 className="display text-4xl md:text-5xl">The math is the product</h2>
          <p className="text-dim">
            There's no oracle and no admin price. The floor is read straight from the chain: the SOL in the vault plus what's
            out on loan, divided by every token that exists. Burns lower the supply automatically, so the floor can never be
            overstated.
          </p>
          <Link href="/docs#how-the-floor-works" className="inline-block font-mono text-sm font-bold text-acid underline underline-offset-4">
            Read how the floor works →
          </Link>
        </div>
        <div className="card card-hot flex flex-col justify-center gap-5">
          <div className="label">floor =</div>
          <div className="font-mono text-xl leading-relaxed md:text-2xl">
            <span className="text-acid">vault SOL</span> + <span className="text-sky">SOL on loan</span>
            <div className="my-2 border-t-3 border-paper" />
            <span className="text-hot">total token supply</span>
          </div>
          <div className="grid grid-cols-3 gap-3 border-t-2 border-slab-2 pt-4 text-center">
            <div><div className="font-mono text-2xl font-bold">90%</div><div className="label">max loan</div></div>
            <div><div className="font-mono text-2xl font-bold">2%</div><div className="label">fee</div></div>
            <div><div className="font-mono text-2xl font-bold">0%</div><div className="label">interest</div></div>
          </div>
        </div>
      </section>

      {/* devnet */}
      <section className="card card-acid space-y-8 md:p-10">
        <div className="space-y-3">
          <span className="tag text-acid">Devnet is live</span>
          <h2 className="display text-4xl md:text-5xl">Try it before it's real</h2>
          <p className="max-w-2xl text-dim">
            Everything works on Solana devnet with free test SOL: back a token, redeem, borrow, launch your own. Break it now so
            mainnet day is boring.
          </p>
        </div>
        <HomeStats />
        <ol className="grid gap-4 md:grid-cols-3">
          {[
            ["Switch your wallet to devnet", "Phantom, Solflare or Backpack: Settings → Developer → Devnet."],
            ["Get free devnet SOL", "From the Solana faucet (faucet.solana.com) — it has no real value."],
            ["Open the app", "Pick a token, back it with 0.01 SOL, then borrow against it — or launch your own."],
          ].map(([t, b], i) => (
            <li key={t} className="border-3 border-paper bg-ink p-4">
              <div className="font-mono text-sm font-bold text-acid">STEP {i + 1}</div>
              <div className="mt-1 font-extrabold">{t}</div>
              <div className="mt-1 text-sm text-dim">{b}</div>
            </li>
          ))}
        </ol>
        <Link href="/app" className="btn btn-auto px-8 py-4 text-base">Open the devnet app →</Link>
      </section>

      {/* faq */}
      <section className="space-y-6">
        <h2 className="display text-4xl md:text-5xl">Questions</h2>
        <div className="space-y-4">
          {FAQ.map(([q, a]) => (
            <details key={q} className="card card-flat group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-extrabold">
                {q}
                <span className="font-mono text-acid transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-dim">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
