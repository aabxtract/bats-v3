"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getBase58Decoder } from "@solana/kit";
import { useSelectedWalletAccount, useSignMessage } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import { INDEXER_URL } from "@/lib/indexer";
import { IS_DEVNET } from "@/lib/env";
import { short } from "@/lib/solana";
import {
  ACTIVE_DAY_POINTS, DAILY_CAP, REFERRAL_PCT, RULES, pointsJoinMessage, rememberRef, savedRef, type BoardRow, type PointsMe,
} from "@/lib/points";
import { WalletButton } from "./WalletButton";

const fmt = (n: number | undefined) => (n ?? 0).toLocaleString("en-US");
const SITE = typeof window === "undefined" ? "" : window.location.origin;

export function PointsView() {
  const params = useSearchParams();
  const [account] = useSelectedWalletAccount();
  const [me, setMe] = useState<PointsMe | null>(null);
  const [board, setBoard] = useState<{ participants: number; rows: BoardRow[] } | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => rememberRef(params.get("ref")), [params]);
  useEffect(() => {
    if (!INDEXER_URL || !IS_DEVNET) return;
    fetch(`${INDEXER_URL}/points/leaderboard?limit=50`).then((r) => (r.ok ? r.json() : null)).then(setBoard).catch(() => setBoard(null));
  }, [nonce]);
  useEffect(() => {
    setMe(null);
    if (!INDEXER_URL || !account || !IS_DEVNET) return;
    fetch(`${INDEXER_URL}/points/${account.address}`).then((r) => r.json()).then(setMe).catch(() => setMe(null));
  }, [account, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  if (!IS_DEVNET) {
    return <p className="py-16 text-center text-muted">The devnet points campaign runs on devnet.usebats.xyz.</p>;
  }

  return (
    <div className="space-y-8 pb-16 pt-8 md:pt-12">
      <section className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-4">
          <span className="tag tag-orange"><span className="dot dot-live" /> Devnet season</span>
          <h1 className="text-[34px] font-medium leading-[1.08] tracking-[-0.04em] md:text-[44px]">Test BATS. Earn points.</h1>
          <p className="max-w-xl text-[16px] leading-relaxed text-muted">
            Borrow, repay, lend and launch on devnet with free test SOL. Every action earns points. At mainnet launch, points
            are used to decide $BATS rewards for testers.
          </p>
          <p className="max-w-xl text-xs leading-relaxed text-subtle">
            Points are a record of your testing, not a token and not a promise of a set amount. Farming with many wallets or
            accounts is screened out before rewards.
          </p>
        </div>
        <YourCard account={account ?? null} me={me} onJoined={reload} participants={board?.participants} />
      </section>

      {me?.joined && me.linked && <Quests me={me} />}

      <section className="grid gap-6 lg:grid-cols-[1fr_1.25fr]">
        <div className="card space-y-4">
          <div className="label">How points work</div>
          <ul className="divide-y divide-line-2 text-sm">
            {RULES.map(([k, v]) => (
              <li key={k} className="flex justify-between py-2.5"><span>{k}</span><span className="num font-medium">{v}</span></li>
            ))}
          </ul>
          <ul className="space-y-1.5 text-xs leading-relaxed text-subtle">
            <li>Each action counts up to {DAILY_CAP} times per day, so come back over several days rather than repeating one thing.</li>
            <li>+{ACTIVE_DAY_POINTS} for every day you&apos;re active, plus one-time quest bonuses.</li>
            <li>Invite friends: you earn {REFERRAL_PCT}% of the points they earn.</li>
            <li>Only actions from wallets that joined and linked Telegram count. Private actions can&apos;t be seen, so they don&apos;t earn.</li>
          </ul>
        </div>
        <Leaderboard board={board} mine={account?.address} />
      </section>
    </div>
  );
}

function YourCard({ account, me, onJoined, participants }: { account: UiWalletAccount | null; me: PointsMe | null; onJoined: () => void; participants?: number }) {
  if (!account) {
    return (
      <div className="card card-glow flex flex-col justify-center gap-4">
        <div className="label">Join the devnet season</div>
        <ol className="space-y-2 text-sm text-muted">
          <li>1. Connect a wallet set to devnet</li>
          <li>2. Sign to join (free, no transaction)</li>
          <li>3. Link your Telegram through @BATSpad_bot</li>
          <li>4. Use the app</li>
        </ol>
        <div><WalletButton /></div>
        {participants !== undefined && <p className="text-xs text-subtle">{fmt(participants)} testers so far</p>}
      </div>
    );
  }
  if (!me) return <div className="card card-glow h-48 animate-pulse" />;
  if (!me.joined || !me.linked) return <JoinCard account={account} me={me} onJoined={onJoined} />;

  const b = me.breakdown!;
  const refLink = `${SITE}/points?ref=${me.refCode}`;
  return (
    <div className="card card-glow space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="label">Your points</div>
          <div className="mt-1 text-[40px] font-medium leading-none tracking-[-0.04em] num">{fmt(me.total)}</div>
        </div>
        <div className="text-right">
          <div className="label">Rank</div>
          <div className="mt-1 text-xl font-medium num">{me.rank ? `#${fmt(me.rank)}` : "—"}<span className="text-sm text-subtle"> / {fmt(me.participants)}</span></div>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {([["Actions", b.actions], ["Quests", b.quests], ["Days", b.days], ["Invites", b.referral]] as const).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-panel p-2.5"><div className="text-[11px] text-subtle">{k}</div><div className="text-sm font-medium num">{fmt(v)}</div></div>
        ))}
      </div>
      <div className="space-y-1.5">
        <div className="flex justify-between text-xs text-subtle"><span>Your invite link</span><span>{fmt(me.referrals)} joined</span></div>
        <CopyField text={refLink} />
      </div>
      <p className="text-xs text-subtle">
        {short(me.wallet)} · Telegram {me.telegram ? `@${me.telegram}` : "linked"} · <Link href="/borrow" className="text-blue">Open the app →</Link>
      </p>
    </div>
  );
}

function JoinCard({ account, me, onJoined }: { account: UiWalletAccount; me: PointsMe; onJoined: () => void }) {
  const signMessage = useSignMessage(account);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = me.joined ? null : savedRef();

  async function join() {
    setErr(null);
    setBusy(true);
    try {
      const ts = Math.floor(Date.now() / 1000);
      const { signature } = await signMessage({ message: new TextEncoder().encode(pointsJoinMessage(account.address, ref, ts)) });
      const r = await fetch(`${INDEXER_URL}/points/join`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: account.address, ref, ts, signature: getBase58Decoder().decode(signature) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "could not join");
      setLink(j.telegramLink);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e).slice(0, 200));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card-glow space-y-4">
      <div className="label">{me.joined ? "One step left" : "Join the devnet season"}</div>
      <Step n={1} done={me.joined || !!link} title="Sign to join" body={`Free: a message signature, not a transaction.${ref ? ` Invited with code ${ref}.` : ""}`} />
      <Step n={2} done={false} title="Link Telegram" body="One Telegram account per wallet. It keeps the leaderboard fair." />
      {!link ? (
        <button className="btn w-full" disabled={busy} onClick={join}>{busy ? "Check your wallet…" : me.joined ? "Sign to get your Telegram link" : "Sign and join"}</button>
      ) : (
        <div className="space-y-2">
          <a href={link} target="_blank" rel="noopener" className="btn w-full">Open @{me.bot} in Telegram <span aria-hidden>→</span></a>
          <button className="w-full text-sm text-muted hover:text-fg" onClick={onJoined}>I&apos;ve linked it, refresh</button>
        </div>
      )}
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}

function Step({ n, done, title, body }: { n: number; done: boolean; title: string; body: string }) {
  return (
    <div className="flex gap-3">
      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-medium ${done ? "bg-blue text-white" : "bg-frame text-muted"}`}>{done ? "✓" : n}</span>
      <div><div className="text-sm font-medium">{title}</div><div className="text-xs text-subtle">{body}</div></div>
    </div>
  );
}

function Quests({ me }: { me: PointsMe }) {
  const done = new Set(me.questsDone ?? []);
  return (
    <section className="space-y-3">
      <div className="label">Quests</div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {me.quests.map((q) => (
          <div key={q.id} className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 ${done.has(q.id) ? "border-blue/25 bg-blue/5" : "border-line bg-white"}`}>
            <span className="flex items-center gap-3 text-sm">
              <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${done.has(q.id) ? "bg-blue text-white" : "border border-line"}`}>{done.has(q.id) ? "✓" : ""}</span>
              {q.title}
            </span>
            <span className="num text-sm font-medium text-subtle">+{fmt(q.points)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Leaderboard({ board, mine }: { board: { participants: number; rows: BoardRow[] } | null; mine?: string }) {
  return (
    <div className="overflow-hidden rounded-[20px] border border-line bg-white">
      <div className="flex items-center justify-between border-b border-line-2 bg-panel px-5 py-3.5 text-[13px] text-subtle">
        <span>Leaderboard</span><span>{board ? `${fmt(board.participants)} testers` : ""}</span>
      </div>
      {!board ? (
        <div className="space-y-2 p-5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-panel" />)}</div>
      ) : board.rows.length === 0 ? (
        <p className="p-10 text-center text-sm text-muted">No points yet. Be the first.</p>
      ) : (
        <ol className="max-h-[520px] divide-y divide-line-2 overflow-y-auto">
          {board.rows.map((r) => (
            <li key={r.wallet} className={`flex items-center justify-between px-5 py-3 text-sm ${r.wallet === mine ? "bg-blue/5" : ""}`}>
              <span className="flex items-center gap-4">
                <span className={`w-7 text-right num ${r.rank <= 3 ? "font-semibold text-orange" : "text-subtle"}`}>{r.rank}</span>
                <span className="num">{short(r.wallet)}{r.wallet === mine && <span className="ml-2 text-xs text-blue">you</span>}</span>
              </span>
              <span className="num font-medium">{fmt(r.total)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function CopyField({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" onClick={() => navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-left text-sm hover:border-fg/30">
      <span className="truncate num">{text.replace(/^https?:\/\//, "")}</span>
      <span className="shrink-0 text-xs font-medium text-blue">{ok ? "Copied" : "Copy"}</span>
    </button>
  );
}
