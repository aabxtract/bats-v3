"use client";
import { useEffect, useState } from "react";
import { address } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import * as B from "@bats/sdk";
import { IS_DEVNET } from "@/lib/env";
import { formatUnits, parseUnits, rpc, sol, tokenBalance } from "@/lib/solana";
import { SOL_MINT, computeUnitLimitIx, quoteExactIn, swapInstructions } from "@/lib/jupiter";
import { RawSendButton } from "./Privacy";
import { useSend } from "./useSend";

type Side = "buy" | "sell";
type Venue = "curve" | "damm" | "jupiter";
interface Quote { venue: Venue; expectedOut: string | null; minOut: string | null; error?: string }

const SLIPPAGES = [50, 100, 200];

/** Buy/sell: BATS launches trade on their Meteora curve (then DAMM v2) via /api/trade; anything else via Jupiter (mainnet). */
export function TradeForm({ v, account, reload }: { v: B.VaultView; account: UiWalletAccount; reload: () => Promise<void> }) {
  const [side, setSide] = useState<Side>("buy");
  const [amt, setAmt] = useState("");
  const [slip, setSlip] = useState(100);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [solBal, setSolBal] = useState<bigint>();
  const [tokBal, setTokBal] = useState<bigint>();
  const [nonce, setNonce] = useState(0);
  const send = useSend(account);
  const dec = v.mintInfo.decimals;
  const amountIn = parseUnits(amt, side === "buy" ? 9 : dec);
  const inMint = side === "buy" ? SOL_MINT : v.mint;
  const outMint = side === "buy" ? v.mint : SOL_MINT;
  const outDec = side === "buy" ? dec : 9;

  useEffect(() => {
    rpc.getBalance(address(account.address)).send().then((r) => setSolBal(BigInt(r.value)));
    tokenBalance(address(account.address), v.mint, v.vault.tokenProgram).then(setTokBal);
  }, [account.address, v.mint, v.vault.tokenProgram, nonce]);

  // Live quote (debounced).
  useEffect(() => {
    setQuote(null);
    if (amountIn <= 0n) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/trade", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ mint: v.mint, side, amountIn: amountIn.toString(), slippageBps: slip, quoteOnly: true }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "quote failed");
        if (j.venue !== "jupiter") { if (live) setQuote(j); return; }
        if (IS_DEVNET) { if (live) setQuote({ venue: "jupiter", expectedOut: null, minOut: null, error: "This token trades through Jupiter, which only runs on mainnet." }); return; }
        const jq = await quoteExactIn(inMint, outMint, amountIn, slip);
        if (live) setQuote({ venue: "jupiter", expectedOut: jq.outAmount, minOut: jq.otherAmountThreshold });
      } catch (e) {
        if (live) setQuote({ venue: "curve", expectedOut: null, minOut: null, error: String((e as Error).message ?? e).slice(0, 160) });
      }
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [amountIn, side, slip, v.mint, inMint, outMint]);

  const have = side === "buy" ? solBal : tokBal;
  const tooMuch = have !== undefined && amountIn > have;
  const ready = !!quote && !quote.error && !!quote.expectedOut && amountIn > 0n && !tooMuch;
  const done = async () => { setAmt(""); setNonce((n) => n + 1); await reload(); };
  const venueLabel = quote?.venue === "curve" ? "Bonding curve" : quote?.venue === "damm" ? "Meteora DAMM v2" : quote?.venue === "jupiter" ? "Jupiter" : "";

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-full bg-frame p-1">
        {(["buy", "sell"] as Side[]).map((s) => (
          <button key={s} type="button" onClick={() => { setSide(s); setAmt(""); }}
            className={`rounded-full py-2 text-sm font-semibold capitalize ${side === s ? (s === "buy" ? "bg-blue text-white" : "bg-orange text-white") : "text-muted hover:text-fg"}`}>
            {s}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between text-xs text-subtle">
        <span>Balance: {have === undefined ? "…" : side === "buy" ? `${sol(have, 4)} SOL` : formatUnits(have, dec)}</span>
        {have ? (
          <button className="font-semibold text-blue" onClick={() => {
            const max = side === "buy" ? (have > 10_000_000n ? have - 10_000_000n : 0n) : have; // keep SOL for fees on buys
            setAmt(formatUnits(max, side === "buy" ? 9 : dec, side === "buy" ? 9 : dec).replace(/,/g, ""));
          }}>max</button>
        ) : null}
      </div>
      <input className="input" placeholder={side === "buy" ? "0.0 SOL" : "0 tokens"} value={amt} onChange={(e) => setAmt(e.target.value)} />
      <div className="flex items-center justify-between text-xs text-subtle">
        <span>Slippage</span>
        <div className="flex gap-1">
          {SLIPPAGES.map((b) => (
            <button key={b} type="button" onClick={() => setSlip(b)}
              className={`rounded-md px-2 py-1 font-semibold ${slip === b ? "bg-fg text-white" : "bg-soft text-muted"}`}>{b / 100}%</button>
          ))}
        </div>
      </div>
      {amountIn > 0n && (
        <div className="space-y-1 rounded-xl bg-soft p-3 text-sm">
          {quote?.error ? (
            <p className="text-orange">{quote.error}</p>
          ) : !quote ? (
            <p className="text-subtle">Getting a quote…</p>
          ) : (
            <>
              <div className="flex justify-between"><span className="text-muted">You receive</span>
                <span className="font-mono font-semibold">≈ {formatUnits(BigInt(quote.expectedOut ?? 0), outDec, 6)} {side === "buy" ? "tokens" : "SOL"}</span></div>
              <div className="flex justify-between text-xs text-subtle"><span>At least</span>
                <span className="font-mono">{formatUnits(BigInt(quote.minOut ?? 0), outDec, 6)}</span></div>
              <div className="flex justify-between text-xs text-subtle"><span>Route</span><span>{venueLabel}</span></div>
            </>
          )}
        </div>
      )}
      {tooMuch && <p className="text-xs text-orange">More than your balance.</p>}
      {quote?.venue === "jupiter" ? (
        <JupiterSend send={send} ready={ready} side={side} inMint={inMint} outMint={outMint} amountIn={amountIn} slip={slip} owner={account.address} onDone={done} />
      ) : (
        <RawSendButton account={account} variant="primary" label={side === "buy" ? "Buy" : "Sell"} disabled={!ready} onDone={async () => done()}
          build={async () => {
            const r = await fetch("/api/trade", {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ mint: v.mint, owner: account.address, side, amountIn: amountIn.toString(), slippageBps: slip }),
            });
            const j = await r.json();
            if (!r.ok || !j.tx) throw new Error(j.error ?? "could not build the trade");
            return Uint8Array.from(atob(j.tx), (c) => c.charCodeAt(0));
          }} />
      )}
      <p className="text-xs text-subtle">Trades go straight to the token&apos;s market; BATS takes no fee on trades.</p>
    </div>
  );
}

function JupiterSend({ send, ready, side, inMint, outMint, amountIn, slip, owner, onDone }: {
  send: ReturnType<typeof useSend>; ready: boolean; side: Side; inMint: string; outMint: string; amountIn: bigint; slip: number; owner: string;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button className="btn" disabled={!ready || busy} onClick={async () => {
        setBusy(true); setMsg(null);
        try {
          const swap = await swapInstructions(await quoteExactIn(inMint, outMint, amountIn, slip), owner);
          await send([computeUnitLimitIx(swap.computeUnits + 50_000), ...swap.instructions], { lookupTables: swap.lookupTables });
          setMsg("Confirmed");
          await onDone();
        } catch (e) {
          setMsg(String((e as Error).message ?? e).slice(0, 200));
        } finally { setBusy(false); }
      }}>{busy ? "Confirm in wallet…" : side === "buy" ? "Buy" : "Sell"}</button>
      {msg && <p className={`text-xs ${msg === "Confirmed" ? "text-blue" : "text-orange"}`}>{msg}</p>}
    </div>
  );
}
