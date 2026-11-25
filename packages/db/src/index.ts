// @bats/db — one SQLite file shared by the indexer and the keeper (Node 24 built-in node:sqlite).
// Every query lives here so the schema has one owner.
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

-- newest floor-program signature fully indexed
CREATE TABLE IF NOT EXISTS cursor (id INTEGER PRIMARY KEY CHECK (id = 1), sig TEXT NOT NULL, slot INTEGER NOT NULL);

-- one row per floor-program instruction (top level or CPI)
CREATE TABLE IF NOT EXISTS events (
  sig TEXT NOT NULL, ix INTEGER NOT NULL, slot INTEGER NOT NULL, block_time INTEGER,
  kind TEXT NOT NULL, mint TEXT, wallet TEXT, amount TEXT, term_secs INTEGER, ok INTEGER NOT NULL,
  PRIMARY KEY (sig, ix)
);
CREATE INDEX IF NOT EXISTS events_mint ON events (mint, slot);

CREATE TABLE IF NOT EXISTS vaults (
  mint TEXT PRIMARY KEY, vault TEXT NOT NULL, token_program TEXT NOT NULL, creator TEXT, floor_bps INTEGER NOT NULL,
  backing TEXT NOT NULL, liquid TEXT NOT NULL, debt TEXT NOT NULL, supply TEXT NOT NULL, decimals INTEGER NOT NULL,
  floor_per_token REAL NOT NULL, created_at INTEGER, updated_slot INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS loans (
  vault TEXT NOT NULL, borrower TEXT NOT NULL, mint TEXT NOT NULL, collateral TEXT NOT NULL, principal TEXT NOT NULL,
  expires_at INTEGER NOT NULL, PRIMARY KEY (vault, borrower)
);

-- a snapshot after every indexed transaction that touched the vault
CREATE TABLE IF NOT EXISTS floor_history (
  mint TEXT NOT NULL, slot INTEGER NOT NULL, block_time INTEGER, backing TEXT NOT NULL, supply TEXT NOT NULL,
  floor_per_token REAL NOT NULL, PRIMARY KEY (mint, slot)
);

-- keeper actions, public: fee routing, payouts, settles, graduated-pool claims
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, job TEXT NOT NULL, mint TEXT, creator TEXT,
  fee TEXT, to_floor TEXT, creator_held TEXT, paid TEXT, burned TEXT, sig TEXT UNIQUE, note TEXT
);
`;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return db;
}

// ---------- cursor ----------
export function getCursor(db: Db): { sig: string; slot: number } | null {
  return (db.prepare("SELECT sig, slot FROM cursor WHERE id = 1").get() as { sig: string; slot: number } | undefined) ?? null;
}
export function setCursor(db: Db, sig: string, slot: number) {
  db.prepare("INSERT INTO cursor (id, sig, slot) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET sig = excluded.sig, slot = excluded.slot").run(sig, slot);
}

// ---------- events ----------
export interface EventRow {
  sig: string; ix: number; slot: number; blockTime: number | null; kind: string; mint: string | null;
  wallet: string | null; amount: string | null; termSecs: number | null; ok: boolean;
}
export function insertEvent(db: Db, e: EventRow) {
  db.prepare(
    `INSERT OR IGNORE INTO events (sig, ix, slot, block_time, kind, mint, wallet, amount, term_secs, ok)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(e.sig, e.ix, e.slot, e.blockTime, e.kind, e.mint, e.wallet, e.amount, e.termSecs, e.ok ? 1 : 0);
}
export function recentEvents(db: Db, opts: { mint?: string; limit?: number } = {}) {
  const limit = Math.min(opts.limit ?? 100, 500);
  return opts.mint
    ? db.prepare("SELECT * FROM events WHERE mint = ? ORDER BY slot DESC, ix DESC LIMIT ?").all(opts.mint, limit)
    : db.prepare("SELECT * FROM events ORDER BY slot DESC, ix DESC LIMIT ?").all(limit);
}

// ---------- vaults + history ----------
export interface VaultRow {
  mint: string; vault: string; tokenProgram: string; creator: string | null; floorBps: number; backing: string; liquid: string;
  debt: string; supply: string; decimals: number; floorPerToken: number; createdAt: number | null; updatedSlot: number;
}
export function upsertVault(db: Db, v: VaultRow) {
  db.prepare(
    `INSERT INTO vaults (mint, vault, token_program, creator, floor_bps, backing, liquid, debt, supply, decimals, floor_per_token, created_at, updated_slot)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint) DO UPDATE SET creator = excluded.creator, backing = excluded.backing, liquid = excluded.liquid,
       debt = excluded.debt, supply = excluded.supply, floor_per_token = excluded.floor_per_token, updated_slot = excluded.updated_slot`,
  ).run(v.mint, v.vault, v.tokenProgram, v.creator, v.floorBps, v.backing, v.liquid, v.debt, v.supply, v.decimals, v.floorPerToken, v.createdAt, v.updatedSlot);
}
export function vaultMintByAddress(db: Db, vault: string): string | null {
  return (db.prepare("SELECT mint FROM vaults WHERE vault = ?").get(vault) as { mint: string } | undefined)?.mint ?? null;
}
export function listVaults(db: Db) {
  return db.prepare("SELECT * FROM vaults ORDER BY CAST(backing AS INTEGER) DESC").all();
}
export function getVault(db: Db, mint: string) {
  return db.prepare("SELECT * FROM vaults WHERE mint = ?").get(mint) ?? null;
}
export function addFloorSnapshot(db: Db, s: { mint: string; slot: number; blockTime: number | null; backing: string; supply: string; floorPerToken: number }) {
  db.prepare(
    `INSERT INTO floor_history (mint, slot, block_time, backing, supply, floor_per_token) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint, slot) DO UPDATE SET backing = excluded.backing, supply = excluded.supply, floor_per_token = excluded.floor_per_token`,
  ).run(s.mint, s.slot, s.blockTime, s.backing, s.supply, s.floorPerToken);
}
export function floorHistory(db: Db, mint: string, limit = 500) {
  return db.prepare("SELECT slot, block_time, backing, supply, floor_per_token FROM floor_history WHERE mint = ? ORDER BY slot ASC LIMIT ?").all(mint, limit);
}

// ---------- loans ----------
export function upsertLoan(db: Db, l: { vault: string; borrower: string; mint: string; collateral: string; principal: string; expiresAt: number }) {
  db.prepare(
    `INSERT INTO loans (vault, borrower, mint, collateral, principal, expires_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(vault, borrower) DO UPDATE SET collateral = excluded.collateral, principal = excluded.principal, expires_at = excluded.expires_at`,
  ).run(l.vault, l.borrower, l.mint, l.collateral, l.principal, l.expiresAt);
}
export function deleteLoan(db: Db, vault: string, borrower: string) {
  db.prepare("DELETE FROM loans WHERE vault = ? AND borrower = ?").run(vault, borrower);
}
export function openLoans(db: Db, mint?: string) {
  return mint ? db.prepare("SELECT * FROM loans WHERE mint = ?").all(mint) : db.prepare("SELECT * FROM loans").all();
}

// ---------- ledger ----------
export interface LedgerEntry {
  job: "route" | "route_graduated" | "payout" | "settle"; mint?: string | null; creator?: string | null; fee?: bigint;
  toFloor?: bigint; creatorHeld?: bigint; paid?: bigint; burned?: bigint; sig: string; note?: string;
}
const s = (v: bigint | undefined) => (v === undefined ? null : v.toString());
export function addLedger(db: Db, e: LedgerEntry) {
  db.prepare(
    `INSERT OR IGNORE INTO ledger (at, job, mint, creator, fee, to_floor, creator_held, paid, burned, sig, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(new Date().toISOString(), e.job, e.mint ?? null, e.creator ?? null, s(e.fee), s(e.toFloor), s(e.creatorHeld), s(e.paid), s(e.burned), e.sig, e.note ?? null);
}
export function ledgerRows(db: Db, limit = 200) {
  return db.prepare("SELECT * FROM ledger ORDER BY id DESC LIMIT ?").all(Math.min(limit, 1000));
}

/** Creator share held by the fee router: everything routed to them minus everything paid out (lamports). */
export function creatorBalances(db: Db): { creator: string; owed: bigint }[] {
  const rows = db.prepare(
    `SELECT creator,
       COALESCE(SUM(CASE WHEN job IN ('route', 'route_graduated') THEN CAST(creator_held AS INTEGER) END), 0)
       - COALESCE(SUM(CASE WHEN job = 'payout' THEN CAST(paid AS INTEGER) END), 0) AS owed
     FROM ledger WHERE creator IS NOT NULL GROUP BY creator`,
  ).all() as { creator: string; owed: number | bigint }[];
  return rows.map((r) => ({ creator: r.creator, owed: BigInt(r.owed) }));
}
export function creatorBalance(db: Db, creator: string): bigint {
  return creatorBalances(db).find((r) => r.creator === creator)?.owed ?? 0n;
}
