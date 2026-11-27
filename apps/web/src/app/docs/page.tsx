import type { Metadata } from "next";
import Link from "next/link";
import { FloorExplainer } from "@/components/FloorExplainer";

export const metadata: Metadata = {
  title: "Docs",
  description: "How BATS floors work: backing, redeeming, borrowing without liquidation, launching with a floor, creator earnings, fees and risks.",
};

const TOC = [
  ["what-is-bats", "What BATS is"],
  ["how-the-floor-works", "How the floor works"],
  ["back", "Back a token"],
  ["redeem", "Redeem at the floor"],
  ["borrow", "Borrow against the floor"],
  ["lend", "Lending pools"],
  ["agents", "Loans for AI agents"],
  ["attach", "Attach a floor to any token"],
  ["launch", "Launch with a floor"],
  ["creators", "Creators"],
  ["fees", "Fees"],
  ["privacy", "Privacy (beta)"],
  ["telegram", "Telegram bot"],
  ["safety", "Admin powers & limits"],
  ["risks", "Risks"],
  ["addresses", "Addresses"],
] as const;

const PROGRAM = "DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2";
const DBC_CONFIG = "D8XUuP48zGhPV4V2weQANziAAXiGYy7cwXahfUpWXYMs";

export default function Docs() {
  return (
    <div className="grid gap-10 pt-10 lg:grid-cols-[220px_1fr]">
      <aside className="lg:sticky lg:top-24 lg:h-fit">
        <div className="space-y-0.5">
          <div className="label px-2 pb-2">On this page</div>
          {TOC.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="block rounded-lg px-3 py-1.5 text-sm text-muted transition-colors hover:bg-panel hover:text-fg">
              {label}
            </a>
          ))}
        </div>
      </aside>

      <article className="prose-bats max-w-3xl">
                <h1 className="display mt-4 text-[clamp(32px,3.6vw,46px)]">How BATS works</h1>
        <p className="text-lg">
          BATS gives any Solana token a SOL floor: a price at which holders can always sell back to the protocol, and borrow
          against, without liquidations. This page explains every action, every fee and every risk.
        </p>

        <h2 id="what-is-bats">What BATS is</h2>
        <p>
          Every token on BATS has a <strong>floor vault</strong>: a program account that holds SOL. The SOL in the vault backs the
          token&apos;s supply. Anyone can add SOL; nobody can take it out except holders redeeming tokens or borrowing against
          them, both at or below the floor.
        </p>
        <ul>
          <li><strong>Holders</strong> can redeem tokens for SOL at the floor, or borrow SOL against them with no interest and no liquidation.</li>
          <li><strong>Communities</strong> can attach a floor to any existing token and back it with SOL.</li>
          <li><strong>Launchers</strong> can launch a new token whose floor exists from the first trade and grows with trading fees.</li>
        </ul>
        <p>Tokens stay plain SPL or Token-2022 tokens. They trade on their normal pools and every aggregator routes them.</p>

        <h2 id="how-the-floor-works">How the floor works</h2>
        <div className="card card-glow my-6 font-mono not-prose">
          <div className="text-sm text-muted">floor per token =</div>
          <div className="mt-2 text-lg">(SOL in the vault above rent + SOL out on loan)</div>
          <div className="my-1 border-t border-line" />
          <div className="text-lg">total token supply</div>
        </div>
        <p>
          Supply is read from the token&apos;s mint, so every burn lowers it automatically. Tokens sitting in DEX pools still count
          as supply, which makes the floor smaller but means it can never be overstated. SOL lent out counts as backing because it
          comes back: either the borrower repays it, or their collateral is burned.
        </p>
        <h3>Why the floor only goes up</h3>
        <p>Every instruction in the program keeps the floor the same or raises it:</p>
        <table>
          <thead><tr><th>Action</th><th>Backing</th><th>Supply</th><th>Floor</th></tr></thead>
          <tbody>
            <tr><td>Back</td><td>+ the SOL sent</td><td>same</td><td>up</td></tr>
            <tr><td>Redeem n tokens</td><td>− 98.5% of their floor value</td><td>− n (burned)</td><td>up (1.5% stays)</td></tr>
            <tr><td>Borrow</td><td>+ 1% of the loan (fee stays)</td><td>same</td><td>up</td></tr>
            <tr><td>Repay</td><td>same (SOL in, debt out)</td><td>same</td><td>same</td></tr>
            <tr><td>Expired loan settled</td><td>− the loan (at most 90% of the collateral&apos;s floor value)</td><td>− collateral (burned)</td><td>up</td></tr>
          </tbody>
        </table>
        <p>
          A simulation test runs about 100,000 random actions through the program&apos;s own math and checks that the floor never
          falls. All amounts use 128-bit integer math and every payout rounds down, in the vault&apos;s favour.
        </p>
        <h3>Try it</h3>
        <p>This toy vault runs the same rules. Press the actions and watch the floor: it never falls.</p>
        <div className="not-prose my-8"><FloorExplainer /></div>
        <h3>Reading a floor honestly</h3>
        <p>
          On a 1-billion-supply token, 10 SOL of backing is a floor of 0.00000001 SOL per token. That looks tiny, and it is. The
          useful number is <strong>floor ÷ market price</strong>: the share of the price you can always get back in SOL. The app
          shows it on every token page.
        </p>

        <h2 id="back">Back a token</h2>
        <p>
          Send any amount of SOL to a token&apos;s vault. It raises the floor for every holder immediately and can never be
          withdrawn. On launch, each vault has a backing cap (see <a href="#safety">limits</a>).
        </p>

        <h2 id="redeem">Redeem at the floor</h2>
        <p>
          Burn tokens and receive SOL at the floor, minus a 2% fee: you get <strong>98%</strong> of their floor value, 1.5% stays
          in the vault (raising the floor for everyone left) and 0.5% goes to BATS. Redeem always works, even when the protocol is
          paused. The only limit is liquid SOL: if much of a vault is out on loan, a large redeem may have to wait for repayments.
        </p>

        <h2 id="borrow">Borrow against the floor</h2>
        <ul>
          <li><strong>Up to 90%</strong> of the floor value of the tokens you lock, paid in SOL.</li>
          <li><strong>2% fee</strong> taken from the loan up front: 1% stays in the vault, 0.5% to the token&apos;s creator, 0.5% to BATS. If the token has no creator, that 0.5% stays in the vault too.</li>
          <li><strong>No interest, no liquidation.</strong> The price can do anything; your loan can&apos;t be called.</li>
          <li><strong>Term: 1 to 30 days.</strong> Extend before it ends by paying the 2% fee again; the new term starts from now.</li>
          <li><strong>Repay any time</strong>, even after expiry, until someone settles the loan. Repaying the full amount returns all your tokens.</li>
          <li><strong>If you don&apos;t repay,</strong> anyone can settle the loan after expiry. Your locked tokens are burned and you keep the SOL. That burn raises the floor.</li>
          <li><strong>Receive it as SOL, USDC or stocks</strong> (mainnet). For USDC or a tokenized stock (xStocks such as NVDAx, SPYx or TSLAx), Jupiter swaps the loan in the same transaction. The loan is still owed in SOL; you can repay from SOL, USDC or the stock. xStocks are issued by Backed and aren&apos;t available to US persons or in some countries.</li>
          <li><strong>One open loan per wallet per token.</strong> Total lending per vault is capped at 50% of its backing, so there&apos;s always SOL for redeems.</li>
        </ul>

        <h2 id="lend">Lending pools</h2>
        <p>
          Every token with a floor can have a lending pool. Lenders put SOL in; borrowers can take their loan from the pool
          instead of the vault, on exactly the same terms. Backing a floor is still a one-way contribution; lending is not.
        </p>
        <ul>
          <li><strong>Deposit SOL, get shares.</strong> Your shares are your slice of everything in the pool: SOL held plus SOL lent out.</li>
          <li><strong>Earn on every loan.</strong> Of each pool loan&apos;s 2% fee, 1% stays in the pool for lenders (1.5% when the token has no creator), 0.5% goes to the creator and 0.5% to BATS. Extending a loan pays the fee again.</li>
          <li><strong>Withdraw any time</strong> up to whatever isn&apos;t lent out. Withdrawals work even if the program is paused.</li>
          <li><strong>Unpaid loans repay the pool.</strong> When a pool loan expires, anyone can settle it: the collateral is cashed out at the floor (98% of its floor value goes to the pool, 0.5% to BATS, 1.5% stays in the vault). A loan is at most 90% of that value, so the pool gets back more than it lent, and the floor rises.</li>
          <li><strong>Limits.</strong> A pool can hold collateral worth at most 40% of the token&apos;s supply, so the vault can always afford to cash it out. The first deposit into a new pool must be at least 0.01 SOL.</li>
          <li><strong>Pool loans don&apos;t change the floor.</strong> They&apos;re lent from the pool, not the vault, so the vault&apos;s backing is untouched until a settle raises it.</li>
        </ul>
        <p>The risk lenders take: if many holders cash out at once and the vault runs short of free SOL, settling a pool loan waits until loans to the vault are repaid or settled.</p>

        <h2 id="agents">Loans for AI agents</h2>
        <p>
          BATS loans need no forms, no price oracle and no liquidation management, which makes them a natural fit for software.
          An agent with its own wallet can borrow against tokens it holds, on exactly the same terms as people.
        </p>
        <ul>
          <li><strong>MCP server.</strong> Tools for Claude, Cursor and other MCP clients: quote, borrow, repay, extend, list loans, and lend into pools.</li>
          <li><strong>A spending ceiling.</strong> Whoever runs the agent sets the most it may borrow or deposit in one go; anything above is refused before it&apos;s signed.</li>
          <li><strong>Vault or pool, chosen for it.</strong> The agent borrows from the token&apos;s lending pool when it can fund the loan, otherwise from the vault.</li>
          <li><strong>Private loans.</strong> With a Helius key, the agent can take its loan straight into a private balance.</li>
        </ul>
        <p>The agent tools are in early access while the packages are prepared for public install.</p>

        <h2 id="attach">Attach a floor to any token</h2>
        <p>
          Anyone can create a floor vault for an existing token. It costs only account rent (about 0.0035 SOL) and
          needs no migration. To keep the floor safe, BATS checks the token when the vault is created:
        </p>
        <ul>
          <li><strong>Mint authority revoked</strong>: nobody can print more supply and dilute the floor.</li>
          <li><strong>Freeze authority revoked</strong>: nobody can freeze the collateral held for loans.</li>
          <li><strong>Token-2022: metadata extensions only.</strong> Transfer fees, transfer hooks, permanent delegates and every other extension are refused.</li>
        </ul>
        <p>Most pump.fun, Meteora and Bags tokens pass. Open a token&apos;s page in the app and it tells you if it doesn&apos;t, and why.</p>

        <h2 id="launch">Launch with a floor</h2>
        <p>
          Launches go out on a <strong>Meteora Dynamic Bonding Curve</strong>, and the floor vault is created in the same
          transaction, so the token has a floor from its first trade.
        </p>
        <ul>
          <li><strong>Supply:</strong> 1,000,000,000 tokens, 6 decimals, no mint authority.</li>
          <li><strong>Curve:</strong> the standard launchpad shape. It starts at about 28 SOL market cap and graduates after about 85 SOL is raised (about 410 SOL market cap).</li>
          <li><strong>Trading fee:</strong> 1% on the curve. Meteora keeps its protocol share; the rest is the launch&apos;s fee stream.</li>
          <li><strong>Floor share:</strong> you choose 20–100% of that fee stream for the floor at launch. It&apos;s recorded on-chain and can&apos;t be changed. The remainder is yours.</li>
          <li><strong>Graduation:</strong> the pool migrates to Meteora DAMM v2. Its liquidity is permanently locked, and its trading fees keep flowing to the floor and to you at the same split.</li>
        </ul>
        <p>BATS takes no cut of launch trading fees. Its revenue is the 0.5% on redeems and loans.</p>

        <h2 id="creators">Creators</h2>
        <p>The wallet that launches a token is recorded on-chain as its creator. Creators earn:</p>
        <ol>
          <li><strong>The rest of the fee share</strong> (100% minus the floor share), collected by the BATS keeper and paid to your wallet automatically once it reaches 0.01 SOL.</li>
          <li><strong>0.5% of every loan</strong> taken against the token, paid to your wallet on-chain at the moment the loan opens.</li>
        </ol>
        <p>Your balance and every payout are on the <Link href="/creator">creators page</Link> and the keeper wallet&apos;s on-chain history.</p>

        <h2 id="fees">Fees</h2>
        <table>
          <thead><tr><th>Action</th><th>Fee</th><th>Where it goes</th></tr></thead>
          <tbody>
            <tr><td>Back</td><td>none</td><td>—</td></tr>
            <tr><td>Redeem</td><td>2% of floor value</td><td>1.5% vault · 0.5% BATS</td></tr>
            <tr><td>Borrow</td><td>2% of the loan</td><td>1% vault · 0.5% creator · 0.5% BATS</td></tr>
            <tr><td>Extend a loan</td><td>2% of the loan</td><td>same as borrow</td></tr>
            <tr><td>Repay</td><td>none</td><td>—</td></tr>
            <tr><td>Launch</td><td>none (network rent only)</td><td>—</td></tr>
            <tr><td>Launch trading</td><td>1% per trade on the curve</td><td>Meteora protocol share, then your floor share to the vault and the rest to you</td></tr>
          </tbody>
        </table>

        <h2 id="privacy">Privacy (beta)</h2>
        <p>
          BATS uses <strong>Helius Privacy Rings</strong> for privacy, and the floor program itself stays public and simple.
        </p>
        <ul>
          <li><strong>Private loans</strong> work on devnet: the borrow and a deposit of the loan into your private ring balance happen in one transaction. What you do with that SOL afterwards is private.</li>
          <li><strong>Stocks can&apos;t be private.</strong> xStocks use Token-2022 features (an issuer delegate, pausing, a transfer hook) that Privacy Rings doesn&apos;t accept, so a loan paid out in stocks is always public. SOL loans can go private.</li>
          <li><strong>Private backing</strong> (sending SOL to a floor straight from a private balance) is tested on devnet and coming to the app. <strong>Private creator payouts</strong> follow.</li>
        </ul>
        <p>
          Be clear about what stays public: the loan itself (wallet, collateral, amount) and the amount that arrives in a vault.
          A ring deposit also shows who deposited and how much. Privacy starts after the deposit.
        </p>

        <h2 id="telegram">Telegram bot</h2>
        <p>
          <a href="https://t.me/BATSpad_bot" target="_blank">@BATSpad_bot</a> never holds keys or funds. It answers with links that
          open a prefilled transaction for you to sign in your own wallet.
        </p>
        <table>
          <thead><tr><th>Command</th><th>Reply</th></tr></thead>
          <tbody>
            <tr><td><code>/floor TICKER</code></td><td>Floor, backing, loans and a link</td></tr>
            <tr><td><code>/back TICKER 2</code></td><td>A link to back it with 2 SOL</td></tr>
            <tr><td><code>/borrow TICKER</code></td><td>A link to borrow against it</td></tr>
            <tr><td><code>/launch TICKER Name</code></td><td>A prefilled launch link</td></tr>
            <tr><td><code>/claim</code></td><td>Your creator earnings</td></tr>
          </tbody>
        </table>

        <h2 id="safety">Admin powers &amp; limits</h2>
        <p>The program has no withdraw instruction: backing can only leave through redeems and loans. The admin can:</p>
        <ul>
          <li><strong>Pause</strong> new vaults, backing and new loans. Redeem, repay and settle always work, so nobody is ever locked in.</li>
          <li><strong>Set the backing cap per vault.</strong> It starts at 25 SOL and will rise in steps as the program proves itself.</li>
          <li><strong>Set the treasury</strong> (where BATS&apos;s 0.5% fees go), the launch key, and the creator of an attached token.</li>
        </ul>
        <p>Before mainnet, the admin and the program&apos;s upgrade authority move to a multisig, so no single key can act alone.</p>

        <h2 id="risks">Risks</h2>
        <ul>
          <li><strong>Smart-contract risk.</strong> Like any on-chain program, a bug could cost funds. The per-vault cap limits what one could cost. Don&apos;t put in more than you can lose.</li>
          <li><strong>Liquidity, not price, is the limit on redeems.</strong> If much of a vault is on loan, large redeems may wait for repayments or expiries.</li>
          <li><strong>Floors on large-supply tokens start very small.</strong> Judge a floor by its ratio to price and how fast it grows.</li>
          <li><strong>Launch fee routing trusts the BATS keeper</strong> to forward fees. Every claim, deposit and payout is on the keeper wallet&apos;s on-chain history.</li>
          <li><strong>Privacy is partial:</strong> loans stay public; privacy covers what happens after the ring deposit.</li>
        </ul>

        <h2 id="addresses">Addresses</h2>
        <table>
          <tbody>
            <tr><td>Floor program</td><td><code>{PROGRAM}</code></td></tr>
            <tr><td>Launchpad config (devnet)</td><td><code>{DBC_CONFIG}</code></td></tr>
            <tr><td>Network</td><td>Solana devnet now · mainnet soon</td></tr>
          </tbody>
        </table>
        <div className="not-prose mt-12 flex flex-wrap gap-4">
          <Link href="/borrow" className="btn btn-auto px-6">Try it on devnet →</Link>
          <Link href="/launch" className="btn btn-ghost btn-auto px-6">Launch a token</Link>
        </div>
      </article>
    </div>
  );
}
