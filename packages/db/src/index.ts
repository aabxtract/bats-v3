// @bats/db — every query in one place, over a tiny async SQL interface so the same code runs on
// Cloudflare D1 (the Worker) and on local SQLite (node:sqlite, for scripts and tests).
export interface Sql {
  run(q: string, ...p: unknown[]): Promise<void>;
  all<T = Record<string, unknown>>(q: string, ...p: unknown[]): Promise<T[]>;
  first<T = Record<string, unknown>>(q: string, ...p: unknown[]): Promise<T | null>;
}
export type Db = Sql;

/** Schema. Also shipped as workers/bats/migrations/0001_init.sql for D1. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS cursor (id INTEGER PRIMARY KEY CHECK (id = 1), sig TEXT NOT NULL, slot INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  sig TEXT NOT NULL, ix INTEGER NOT NULL, slot INTEGER NOT NULL, block_time INTEGER,
  kind TEXT NOT NULL, mint TEXT, wallet TEXT, amount TEXT, term_secs INTEGER, ok INTEGER NOT NULL,
  PRIMARY KEY (sig, ix)
);
CREATE INDEX IF NOT EXISTS events_mint ON events (mint, slot);
CREATE TABLE IF NOT EXISTS vaults (
  mint TEXT PRIMARY KEY, vault TEXT NOT NULL, token_program TEXT NOT NULL, creator TEXT, floor_bps INTEGER NOT NULL,
  backing TEXT NOT NULL, liquid TEXT NOT NULL, debt TEXT NOT NULL, supply TEXT NOT NULL, decimals INTEGER NOT NULL,
  floor_per_token REAL NOT NULL, created_at INTEGER, updated_slot INTEGER NOT NULL, symbol TEXT, name TEXT, image TEXT
);
CREATE TABLE IF NOT EXISTS loans (
  vault TEXT NOT NULL, borrower TEXT NOT NULL, mint TEXT NOT NULL, collateral TEXT NOT NULL, principal TEXT NOT NULL,
  expires_at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'vault', PRIMARY KEY (vault, borrower)
);
CREATE TABLE IF NOT EXISTS pools (
  mint TEXT PRIMARY KEY, pool TEXT NOT NULL, total_shares TEXT NOT NULL, lent TEXT NOT NULL, locked TEXT NOT NULL,
  available TEXT NOT NULL, value TEXT NOT NULL, updated_slot INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS floor_history (
  mint TEXT NOT NULL, slot INTEGER NOT NULL, block_time INTEGER, backing TEXT NOT NULL, supply TEXT NOT NULL,
  floor_per_token REAL NOT NULL, PRIMARY KEY (mint, slot)
);
CREATE TABLE IF NOT EXISTS creator_prefs (
  creator TEXT PRIMARY KEY, private INTEGER NOT NULL, updated_at INTEGER NOT NULL, signature TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, job TEXT NOT NULL, mint TEXT, creator TEXT,
  fee TEXT, to_floor TEXT, creator_held TEXT, paid TEXT, burned TEXT, sig TEXT UNIQUE, note TEXT
);
CREATE TABLE IF NOT EXISTS participants (
  wallet TEXT PRIMARY KEY, ref_code TEXT NOT NULL UNIQUE, referrer TEXT, link_code TEXT NOT NULL UNIQUE,
  tg_id INTEGER UNIQUE, tg_user TEXT, joined_at INTEGER NOT NULL, linked_at INTEGER
);
CREATE INDEX IF NOT EXISTS participants_referrer ON participants (referrer);
CREATE INDEX IF NOT EXISTS events_wallet ON events (wallet, block_time);
`;

// ---------- adapters ----------
interface D1Like {
  prepare(q: string): { bind(...p: unknown[]): { run(): Promise<unknown>; all(): Promise<{ results: unknown[] }>; first(): Promise<unknown> } };
  exec(q: string): Promise<unknown>;
}
export function d1(db: D1Like): Sql {
  return {
    run: async (q, ...p) => { await db.prepare(q).bind(...p).run(); },
    all: async <T>(q: string, ...p: unknown[]) => (await db.prepare(q).bind(...p).all()).results as T[],
    first: async <T>(q: string, ...p: unknown[]) => ((await db.prepare(q).bind(...p).first()) as T | null) ?? null,
  };
}
/** Cloudflare D1 over its REST API (for jobs that run outside the Worker, e.g. GitHub Actions). */
export function d1Http(accountId: string, databaseId: string, token: string): Sql {
  const call = async (q: string, p: unknown[]) => {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ sql: q, params: p.map((v) => (typeof v === "bigint" ? v.toString() : v === undefined ? null : v)) }),
    });
    const j = (await r.json()) as { success: boolean; errors?: { message: string }[]; result?: { results: unknown[] }[] };
    if (!j.success) throw new Error(`D1: ${j.errors?.map((e) => e.message).join("; ")}`);
    return (j.result?.[0]?.results ?? []) as Record<string, unknown>[];
  };
  return {
    run: async (q, ...p) => { await call(q, p); },
    all: async <T>(q: string, ...p: unknown[]) => (await call(q, p)) as T[],
    first: async <T>(q: string, ...p: unknown[]) => ((await call(q, p))[0] as T | undefined) ?? null,
  };
}

/** Local SQLite (Node 24). Creates the schema. */
export async function openSqlite(path: string): Promise<Sql> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  const norm = (p: unknown[]) => p.map((v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v)) as never[];
  return {
    run: async (q, ...p) => { db.prepare(q).run(...norm(p)); },
    all: async <T>(q: string, ...p: unknown[]) => db.prepare(q).all(...norm(p)) as T[],
    first: async <T>(q: string, ...p: unknown[]) => (db.prepare(q).get(...norm(p)) as T | undefined) ?? null,
  };
}

// ---------- cursor ----------
export const getCursor = (db: Db) => db.first<{ sig: string; slot: number }>("SELECT sig, slot FROM cursor WHERE id = 1");
export const setCursor = (db: Db, sig: string, slot: number) =>
  db.run("INSERT INTO cursor (id, sig, slot) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET sig = excluded.sig, slot = excluded.slot", sig, slot);

// ---------- events ----------
export interface EventRow {
  sig: string; ix: number; slot: number; blockTime: number | null; kind: string; mint: string | null;
  wallet: string | null; amount: string | null; termSecs: number | null; ok: boolean;
}
export const insertEvent = (db: Db, e: EventRow) =>
  db.run(
    `INSERT OR IGNORE INTO events (sig, ix, slot, block_time, kind, mint, wallet, amount, term_secs, ok) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.sig, e.ix, e.slot, e.blockTime, e.kind, e.mint, e.wallet, e.amount, e.termSecs, e.ok ? 1 : 0,
  );
export function recentEvents(db: Db, opts: { mint?: string; limit?: number } = {}) {
  const limit = Math.min(opts.limit ?? 100, 500);
  return opts.mint
    ? db.all("SELECT * FROM events WHERE mint = ? ORDER BY slot DESC, ix DESC LIMIT ?", opts.mint, limit)
    : db.all("SELECT * FROM events ORDER BY slot DESC, ix DESC LIMIT ?", limit);
}

// ---------- vaults + history ----------
export interface VaultRow {
  mint: string; vault: string; tokenProgram: string; creator: string | null; floorBps: number; backing: string; liquid: string;
  debt: string; supply: string; decimals: number; floorPerToken: number; createdAt: number | null; updatedSlot: number;
}
export const upsertVault = (db: Db, v: VaultRow) =>
  db.run(
    `INSERT INTO vaults (mint, vault, token_program, creator, floor_bps, backing, liquid, debt, supply, decimals, floor_per_token, created_at, updated_slot)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint) DO UPDATE SET creator = excluded.creator, backing = excluded.backing, liquid = excluded.liquid,
       debt = excluded.debt, supply = excluded.supply, floor_per_token = excluded.floor_per_token, updated_slot = excluded.updated_slot`,
    v.mint, v.vault, v.tokenProgram, v.creator, v.floorBps, v.backing, v.liquid, v.debt, v.supply, v.decimals, v.floorPerToken, v.createdAt, v.updatedSlot,
  );
/** Token name/symbol (from on-chain metadata), used by the bots to resolve tickers. */
export const setVaultMeta = (db: Db, mint: string, name: string | null, symbol: string | null, image: string | null = null) =>
  db.run("UPDATE vaults SET name = ?, symbol = ?, image = ? WHERE mint = ?", name, symbol, image, mint);
export const vaultMeta = (db: Db, mint: string) => db.first<{ name: string | null; symbol: string | null }>("SELECT name, symbol FROM vaults WHERE mint = ?", mint);
export const vaultsMissingMeta = (db: Db, limit = 3) =>
  db.all<{ mint: string }>("SELECT mint FROM vaults WHERE image IS NULL ORDER BY updated_slot DESC LIMIT ?", limit);
export const vaultMintByAddress = async (db: Db, vault: string) =>
  (await db.first<{ mint: string }>("SELECT mint FROM vaults WHERE vault = ?", vault))?.mint ?? null;
export const listVaults = (db: Db) => db.all("SELECT * FROM vaults ORDER BY CAST(backing AS INTEGER) DESC");
export const getVault = (db: Db, mint: string) => db.first("SELECT * FROM vaults WHERE mint = ?", mint);
export const addFloorSnapshot = (db: Db, s: { mint: string; slot: number; blockTime: number | null; backing: string; supply: string; floorPerToken: number }) =>
  db.run(
    `INSERT INTO floor_history (mint, slot, block_time, backing, supply, floor_per_token) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint, slot) DO UPDATE SET backing = excluded.backing, supply = excluded.supply, floor_per_token = excluded.floor_per_token`,
    s.mint, s.slot, s.blockTime, s.backing, s.supply, s.floorPerToken,
  );
export const floorHistory = (db: Db, mint: string, limit = 500) =>
  db.all("SELECT slot, block_time, backing, supply, floor_per_token FROM floor_history WHERE mint = ? ORDER BY slot ASC LIMIT ?", mint, limit);

// ---------- loans ----------
/** `vault` is the loan's lender: the vault for vault loans, the pool for pool loans (kind = "pool"). */
export const upsertLoan = (db: Db, l: { vault: string; borrower: string; mint: string; collateral: string; principal: string; expiresAt: number; kind?: "vault" | "pool" }) =>
  db.run(
    `INSERT INTO loans (vault, borrower, mint, collateral, principal, expires_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(vault, borrower) DO UPDATE SET collateral = excluded.collateral, principal = excluded.principal, expires_at = excluded.expires_at`,
    l.vault, l.borrower, l.mint, l.collateral, l.principal, l.expiresAt, l.kind ?? "vault",
  );
export const deleteLoan = (db: Db, vault: string, borrower: string) => db.run("DELETE FROM loans WHERE vault = ? AND borrower = ?", vault, borrower);
export const openLoans = (db: Db, mint?: string) =>
  mint ? db.all("SELECT * FROM loans WHERE mint = ?", mint) : db.all("SELECT * FROM loans");

// ---------- lending pools ----------
export interface PoolRow { mint: string; pool: string; totalShares: string; lent: string; locked: string; available: string; value: string; updatedSlot: number }
export const upsertPool = (db: Db, p: PoolRow) =>
  db.run(
    `INSERT INTO pools (mint, pool, total_shares, lent, locked, available, value, updated_slot) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(mint) DO UPDATE SET total_shares = excluded.total_shares, lent = excluded.lent, locked = excluded.locked,
       available = excluded.available, value = excluded.value, updated_slot = excluded.updated_slot`,
    p.mint, p.pool, p.totalShares, p.lent, p.locked, p.available, p.value, p.updatedSlot,
  );
export const getPool = (db: Db, mint: string) => db.first("SELECT * FROM pools WHERE mint = ?", mint);
export const listPools = (db: Db) =>
  db.all(`SELECT p.*, v.symbol, v.name, v.image, v.floor_per_token, v.backing FROM pools p LEFT JOIN vaults v ON v.mint = p.mint
          ORDER BY CAST(p.value AS INTEGER) DESC`);
export const poolMintByAddress = async (db: Db, pool: string) =>
  (await db.first<{ mint: string }>("SELECT mint FROM pools WHERE pool = ?", pool))?.mint ?? null;

// ---------- ledger ----------
export interface LedgerEntry {
  job: "route" | "route_graduated" | "payout" | "settle"; mint?: string | null; creator?: string | null; fee?: bigint;
  toFloor?: bigint; creatorHeld?: bigint; paid?: bigint; burned?: bigint; sig: string; note?: string;
}
const s = (v: bigint | undefined) => (v === undefined ? null : v.toString());
export const addLedger = (db: Db, e: LedgerEntry) =>
  db.run(
    `INSERT OR IGNORE INTO ledger (at, job, mint, creator, fee, to_floor, creator_held, paid, burned, sig, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    new Date().toISOString(), e.job, e.mint ?? null, e.creator ?? null, s(e.fee), s(e.toFloor), s(e.creatorHeld), s(e.paid), s(e.burned), e.sig, e.note ?? null,
  );
export const ledgerRows = (db: Db, limit = 200) => db.all("SELECT * FROM ledger ORDER BY id DESC LIMIT ?", Math.min(limit, 1000));

/** Creator share held by the fee router: everything routed to them minus everything paid out (lamports). */
export async function creatorBalances(db: Db): Promise<{ creator: string; owed: bigint }[]> {
  const rows = await db.all<{ creator: string; owed: number | bigint }>(
    `SELECT creator,
       COALESCE(SUM(CASE WHEN job IN ('route', 'route_graduated') THEN CAST(creator_held AS INTEGER) END), 0)
       - COALESCE(SUM(CASE WHEN job = 'payout' THEN CAST(paid AS INTEGER) END), 0) AS owed
     FROM ledger WHERE creator IS NOT NULL GROUP BY creator`,
  );
  return rows.map((r) => ({ creator: r.creator, owed: BigInt(r.owed) }));
}
export const creatorBalance = async (db: Db, creator: string) => (await creatorBalances(db)).find((r) => r.creator === creator)?.owed ?? 0n;

// ---------- creator payout preference ----------
export const getCreatorPref = async (db: Db, creator: string) =>
  (await db.first<{ private: number; updated_at: number }>("SELECT private, updated_at FROM creator_prefs WHERE creator = ?", creator)) ?? null;
export const setCreatorPref = (db: Db, creator: string, priv: boolean, updatedAt: number, signature: string) =>
  db.run(
    `INSERT INTO creator_prefs (creator, private, updated_at, signature) VALUES (?, ?, ?, ?)
     ON CONFLICT(creator) DO UPDATE SET private = excluded.private, updated_at = excluded.updated_at, signature = excluded.signature
     WHERE excluded.updated_at > creator_prefs.updated_at`,
    creator, priv ? 1 : 0, updatedAt, signature,
  );
export const privateCreators = async (db: Db) =>
  new Set((await db.all<{ creator: string }>("SELECT creator FROM creator_prefs WHERE private = 1")).map((r) => r.creator));

/** The exact message a creator signs to choose public or private payouts. */
export function payoutPrefMessage(creator: string, priv: boolean, ts: number): string {
  return `BATS payout preference
wallet: ${creator}
payouts: ${priv ? "private" : "public"}
time: ${ts}`;
}

export * from "./points.ts";
