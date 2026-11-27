import Link from "next/link";
import { HomeStats } from "@/components/HomeStats";
import { TokenCloud, TokenTicker } from "@/components/TokenCloud";

const PILLARS = [
  {
    tag: "Launch", tone: "orange", title: "Launch with a floor",
    body: "Put your token on a bonding curve with its SOL floor created in the same transaction. Pick how much of every trade's fee flows into the floor. It grows with volume.",
    cta: { href: "/launch", label: "Launch a token" },
  },
  {
    tag: "Trade", tone: "blue", title: "Trade on the real market",
    body: "Buy and sell straight from the token page: on the curve before graduation, on its locked DAMM v2 pool after, and through Jupiter for any other token.",
    cta: { href: "/app", label: "Browse tokens" },
  },
  {
    tag: "Borrow", tone: "dark", title: "Borrow privately",
    body: "Lock tokens and borrow up to 90% of their floor value in SOL or USDC. No interest, no liquidation. Send the SOL straight into a private balance.",
    cta: { href: "/docs#borrow", label: "How borrowing works" },
  },
];

const MORE = [
  ["Cash out at the floor, any time", "Burn tokens for SOL at the floor, minus 2%. Whatever the chart does, the floor is there."],
  ["Back a floor privately", "Send SOL to any token's floor from a private balance. The amount is public; where it came from isn't."],
  ["Borrow in SOL or USDC", "Take your loan as SOL, or as USDC in the same transaction. Repay any time to get your tokens back."],
  ["Creators get paid", "Launchers earn their share of trading fees plus 0.5% of every loan against their token, publicly or privately."],
  ["Floor any token", "pump.fun, Meteora, Bags: attach a floor to any existing token with revoked authorities. No migration."],
  ["Every action on a public ledger", "Fee routing, payouts and settled loans are all published with their transactions."],
];

const FAQ = [
  ["What does “private” mean here?", "Privacy runs on Helius Privacy Rings. You can borrow straight into a private balance and back floors from one; what happens to that SOL afterwards stays private. The loan itself (wallet, collateral, amount) and trades stay public."],
  ["Can the floor go down?", "No. Every action either adds SOL, removes tokens, or pays out less than the floor. A simulation test runs about 100,000 random actions through the program's math to check it."],
  ["What happens if I don't repay a loan?", "You keep the SOL. After the loan expires, anyone can settle it, which burns your locked tokens and raises the floor for everyone else."],
  ["Why is the floor so small on my token?", "The floor is backing divided by total supply. On a 1-billion-supply token, 10 SOL is 0.00000001 SOL each. Watch the floor-to-price ratio and how fast it grows."],
  ["Is it audited?", "Not yet. That's why each vault has a backing cap at launch, raised in steps. Read the risks in the docs first."],
];

const tone = (t: string) => (t === "orange" ? "tag tag-orange" : t === "dark" ? "tag tag-dark" : "tag");

export default function Landing() {
  return (
    <div className="space-y-28">
      <section className="relative grid items-center gap-12 pt-14 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
        <div className="grid-bg pointer-events-none absolute inset-x-0 -top-10 h-[520px]" />
        <div className="relative space-y-7">
          <span className="tag"><span className="h-1.5 w-1.5 rounded-full bg-blue" /> Live on devnet · mainnet soon</span>
          <h1 className="display text-5xl sm:text-6xl lg:text-7xl">
            Launch, trade and borrow <span className="text-blue">privately</span> on Solana.
          </h1>
          <p className="max-w-xl text-lg text-muted">
            BATS gives your memes a SOL floor. Holders can always cash out at it, borrow against it with no liquidations, and
            keep it private. Your memes, worth more and doing more.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/launch" className="btn btn-orange btn-auto px-6 py-3.5 text-base">Launch a token</Link>
            <Link href="/app" className="btn btn-auto px-6 py-3.5 text-base">Open the app →</Link>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
            <span>✓ Floors only go up</span><span>✓ No liquidations</span><span>✓ Private loans & backing</span>
          </div>
        </div>
        <div className="relative"><TokenCloud /></div>
      </section>

      <TokenTicker />

      <section className="space-y-10">
        <div className="max-w-2xl space-y-3">
          <h2 className="display text-4xl md:text-5xl">One place to launch, trade and borrow</h2>
          <p className="text-lg text-muted">Everything your token needs to be worth more than a chart.</p>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {PILLARS.map((p) => (
            <div key={p.tag} className="card flex flex-col gap-4 p-6">
              <span className={`${tone(p.tone)} w-fit`}>{p.tag}</span>
              <h3 className="display text-2xl">{p.title}</h3>
              <p className="flex-1 text-muted">{p.body}</p>
              <Link href={p.cta.href} className="text-sm font-semibold text-blue">{p.cta.label} →</Link>
            </div>
          ))}
        </div>
      </section>

      <section className="relative left-1/2 w-screen -translate-x-1/2 overflow-hidden bg-night py-24 text-white">
        <div className="glow-blue absolute -left-20 top-0 h-96 w-96 rounded-full" />
        <div className="glow-orange absolute -right-10 bottom-0 h-80 w-80 rounded-full" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 md:px-6 lg:grid-cols-2">
          <div className="space-y-5">
            <span className="tag bg-white/10 text-white">Worth more</span>
            <h2 className="display text-4xl md:text-5xl">A floor that only goes up</h2>
            <p className="text-lg text-white/70">
              Every BATS token has a vault of SOL behind it. Backing adds to it, redeems and loan fees leave some behind, and
              expired loans burn supply. Nothing pushes it down. That&apos;s what makes a meme worth more than its chart.
            </p>
            <Link href="/docs#how-the-floor-works" className="inline-block font-semibold text-blue-glow">How the floor works →</Link>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/5 p-7 backdrop-blur">
            <div className="text-sm text-white/60">floor per token =</div>
            <div className="mt-3 font-mono text-xl md:text-2xl">
              <span className="text-blue-glow">SOL in the vault</span> + <span className="text-orange">SOL on loan</span>
              <div className="my-3 h-px bg-white/20" />
              <span>total token supply</span>
            </div>
            <div className="mt-6 grid grid-cols-3 gap-3 text-center">
              {[["90%", "max loan"], ["2%", "fee"], ["0%", "interest"]].map(([a, b]) => (
                <div key={b} className="rounded-2xl bg-white/5 p-3">
                  <div className="font-mono text-2xl font-semibold">{a}</div>
                  <div className="text-xs uppercase tracking-wider text-white/50">{b}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-10">
        <div className="max-w-2xl space-y-3">
          <h2 className="display text-4xl md:text-5xl">And do more</h2>
          <p className="text-lg text-muted">A floor turns a meme into something you can use.</p>
        </div>
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {MORE.map(([t, b], i) => (
            <div key={t} className="card space-y-2 p-6">
              <div className={`grid h-10 w-10 place-items-center rounded-xl text-lg font-bold ${i % 3 === 0 ? "bg-blue/10 text-blue" : i % 3 === 1 ? "bg-orange/10 text-orange" : "bg-fg text-white"}`}>
                {["↓", "◐", "$", "★", "+", "≡"][i]}
              </div>
              <h3 className="font-semibold">{t}</h3>
              <p className="text-sm text-muted">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="card card-glow space-y-8 p-8 md:p-12">
        <div className="max-w-2xl space-y-3">
          <span className="tag tag-orange">Devnet is live</span>
          <h2 className="display text-4xl md:text-5xl">Try it before it&apos;s real</h2>
          <p className="text-lg text-muted">Launch, trade, borrow and go private with free test SOL. Break it now so mainnet day is boring.</p>
        </div>
        <HomeStats />
        <ol className="grid gap-4 md:grid-cols-3">
          {[
            ["Switch your wallet to devnet", "Phantom, Solflare or Backpack: Settings → Developer → Devnet."],
            ["Get free devnet SOL", "From faucet.solana.com. It has no real value."],
            ["Open the app", "Trade a token, borrow against it, or launch your own."],
          ].map(([t, b], i) => (
            <li key={t} className="rounded-2xl bg-soft p-5">
              <div className="text-sm font-semibold text-blue">Step {i + 1}</div>
              <div className="mt-1 font-semibold">{t}</div>
              <div className="mt-1 text-sm text-muted">{b}</div>
            </li>
          ))}
        </ol>
        <Link href="/app" className="btn btn-auto px-8 py-4 text-base">Open the devnet app →</Link>
      </section>

      <section className="grid gap-10 lg:grid-cols-[1fr_1.6fr]">
        <div className="space-y-3">
          <h2 className="display text-4xl md:text-5xl">Questions</h2>
          <p className="text-muted">More in the <Link href="/docs" className="font-semibold text-blue">docs</Link>.</p>
        </div>
        <div className="space-y-3">
          {FAQ.map(([q, a]) => (
            <details key={q} className="card card-flat group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {q}
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-soft text-blue transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-muted">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
