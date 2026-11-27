// Devnet points campaign. Points are computed from indexed on-chain events every time they're read, so the
// rules can change without re-scoring anything. Only wallets that joined (signed) AND linked a Telegram
// account earn. Pure scoring lives here so the worker, the bot and the tests share it.
import type { Db } from "./index.ts";

/** Points per action, counted at most DAILY_CAP times per action type per UTC day. */
export const ACTION_POINTS: Record<string, number> = {
  borrow: 50, pool_borrow: 50,
  repay: 60, pool_repay: 60,
  extend: 20, pool_extend: 20,
  lend: 40, unlend: 10,
  back: 30, redeem: 20,
  launch: 150, attach: 75, pool_init: 50,
};
export const DAILY_CAP = 3;
/** Each UTC day with at least one counted action. */
export const ACTIVE_DAY_POINTS = 20;
/** Referrers earn this share of each verified referee's own points. */
export const REFERRAL_BPS = 1000;

export interface Quest { id: string; title: string; points: number; done: (kinds: Set<string>) => boolean }
const any = (k: Set<string>, ...xs: string[]) => xs.some((x) => k.has(x));
export const QUESTS: Quest[] = [
  { id: "borrow", title: "Take your first loan", points: 100, done: (k) => any(k, "borrow", "pool_borrow") },
  { id: "repay", title: "Repay a loan", points: 100, done: (k) => any(k, "repay", "pool_repay") },
  { id: "lend", title: "Deposit into a lending pool", points: 100, done: (k) => k.has("lend") },
  { id: "back", title: "Back a token's floor", points: 50, done: (k) => k.has("back") },
  { id: "launch", title: "Launch a token", points: 200, done: (k) => k.has("launch") },
  { id: "all", title: "Do all of the above", points: 300, done: (k) => any(k, "borrow", "pool_borrow") && any(k, "repay", "pool_repay") && k.has("lend") && k.has("back") && k.has("launch") },
];

export interface DailyCount { wallet: string; kind: string; day: number; n: number }
export interface Score {
  wallet: string; actions: number; quests: number; days: number; referral: number; total: number;
  questsDone: string[]; counts: Record<string, number>;
}

/** Score every wallet from per-day action counts, then add referral shares. */
export function score(rows: DailyCount[], referrerOf: Map<string, string | null> = new Map()): Score[] {
  const by = new Map<string, { actions: number; days: Set<number>; kinds: Set<string>; counts: Record<string, number> }>();
  for (const r of rows) {
    const pts = ACTION_POINTS[r.kind];
    if (!pts) continue;
    const s = by.get(r.wallet) ?? { actions: 0, days: new Set(), kinds: new Set(), counts: {} };
    const n = Math.min(Number(r.n), DAILY_CAP);
    s.actions += n * pts;
    s.days.add(Number(r.day));
    s.kinds.add(r.kind);
    s.counts[r.kind] = (s.counts[r.kind] ?? 0) + Number(r.n);
    by.set(r.wallet, s);
  }
  const out = new Map<string, Score>();
  for (const [wallet, s] of by) {
    const done = QUESTS.filter((q) => q.done(s.kinds));
    const quests = done.reduce((a, q) => a + q.points, 0);
    const days = s.days.size * ACTIVE_DAY_POINTS;
    out.set(wallet, { wallet, actions: s.actions, quests, days, referral: 0, total: s.actions + quests + days, questsDone: done.map((q) => q.id), counts: s.counts });
  }
  // Referral share of each referee's own points (never of their referral points, so it doesn't chain).
  const shares = new Map<string, number>();
  for (const s of out.values()) {
    const ref = referrerOf.get(s.wallet);
    if (ref) shares.set(ref, (shares.get(ref) ?? 0) + Math.floor((s.total * REFERRAL_BPS) / 10_000));
  }
  for (const [ref, pts] of shares) {
    const s = out.get(ref) ?? { wallet: ref, actions: 0, quests: 0, days: 0, referral: 0, total: 0, questsDone: [], counts: {} };
    s.referral = pts;
    s.total += pts;
    out.set(ref, s);
  }
  return [...out.values()].sort((a, b) => b.total - a.total || a.wallet.localeCompare(b.wallet));
}

// ---------- participants ----------
export interface Participant {
  wallet: string; ref_code: string; referrer: string | null; link_code: string;
  tg_id: number | null; tg_user: string | null; joined_at: number; linked_at: number | null;
}
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function code(len: number): string {
  const b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
}

/** The exact message a wallet signs to join. */
export function pointsJoinMessage(wallet: string, ref: string | null, ts: number): string {
  return `Join BATS devnet points
wallet: ${wallet}
referral: ${ref ?? "none"}
time: ${ts}`;
}

export const getParticipant = (db: Db, wallet: string) => db.first<Participant>("SELECT * FROM participants WHERE wallet = ?", wallet);
export const participantByTelegram = (db: Db, tgId: number) => db.first<Participant>("SELECT * FROM participants WHERE tg_id = ?", tgId);

/** Join (idempotent): returns the participant, creating it with fresh codes the first time. */
export async function joinPoints(db: Db, wallet: string, ref: string | null, at: number): Promise<Participant> {
  const have = await getParticipant(db, wallet);
  if (have) return have;
  const referrer = ref ? (await db.first<{ wallet: string }>("SELECT wallet FROM participants WHERE ref_code = ?", ref.toUpperCase()))?.wallet ?? null : null;
  for (let i = 0; i < 5; i++) {
    try {
      await db.run(
        "INSERT INTO participants (wallet, ref_code, referrer, link_code, joined_at) VALUES (?, ?, ?, ?, ?)",
        wallet, code(6), referrer === wallet ? null : referrer, code(12), at,
      );
      break;
    } catch (e) {
      if (i === 4) throw e; // code collision: retry with new codes
    }
  }
  return (await getParticipant(db, wallet))!;
}

export type LinkResult = { ok: true; wallet: string } | { ok: false; reason: "unknown_code" | "wallet_linked" | "telegram_linked" };
/** Link a Telegram account to the wallet that owns this link code. One Telegram account per wallet, and vice versa. */
export async function linkTelegram(db: Db, linkCode: string, tgId: number, tgUser: string | null, at: number): Promise<LinkResult> {
  const p = await db.first<Participant>("SELECT * FROM participants WHERE link_code = ?", linkCode.toUpperCase());
  if (!p) return { ok: false, reason: "unknown_code" };
  if (p.tg_id !== null) return p.tg_id === tgId ? { ok: true, wallet: p.wallet } : { ok: false, reason: "wallet_linked" };
  const other = await participantByTelegram(db, tgId);
  if (other) return { ok: false, reason: "telegram_linked" };
  await db.run("UPDATE participants SET tg_id = ?, tg_user = ?, linked_at = ? WHERE wallet = ? AND tg_id IS NULL", tgId, tgUser, at, p.wallet);
  return { ok: true, wallet: p.wallet };
}

/** Every verified wallet's score, ranked. `since` = campaign start (unix seconds). */
export async function leaderboard(db: Db, since: number): Promise<Score[]> {
  const kinds = Object.keys(ACTION_POINTS);
  const rows = await db.all<DailyCount>(
    `SELECT e.wallet AS wallet, e.kind AS kind, CAST(e.block_time / 86400 AS INTEGER) AS day, COUNT(*) AS n
     FROM events e JOIN participants p ON p.wallet = e.wallet
     WHERE e.ok = 1 AND p.tg_id IS NOT NULL AND e.block_time >= ? AND e.kind IN (${kinds.map(() => "?").join(",")})
     GROUP BY e.wallet, e.kind, day`,
    since, ...kinds,
  );
  const verified = await db.all<{ wallet: string; referrer: string | null }>(
    `SELECT p.wallet, CASE WHEN r.tg_id IS NOT NULL THEN p.referrer END AS referrer
     FROM participants p LEFT JOIN participants r ON r.wallet = p.referrer WHERE p.tg_id IS NOT NULL`,
  );
  return score(rows, new Map(verified.map((v) => [v.wallet, v.referrer])));
}

export const referralCount = async (db: Db, wallet: string) =>
  (await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM participants WHERE referrer = ? AND tg_id IS NOT NULL", wallet))?.n ?? 0;
export const participantCount = async (db: Db) =>
  (await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM participants WHERE tg_id IS NOT NULL"))?.n ?? 0;
