-- Same schema as packages/db SCHEMA.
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
  floor_per_token REAL NOT NULL, created_at INTEGER, updated_slot INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS loans (
  vault TEXT NOT NULL, borrower TEXT NOT NULL, mint TEXT NOT NULL, collateral TEXT NOT NULL, principal TEXT NOT NULL,
  expires_at INTEGER NOT NULL, PRIMARY KEY (vault, borrower)
);
CREATE TABLE IF NOT EXISTS floor_history (
  mint TEXT NOT NULL, slot INTEGER NOT NULL, block_time INTEGER, backing TEXT NOT NULL, supply TEXT NOT NULL,
  floor_per_token REAL NOT NULL, PRIMARY KEY (mint, slot)
);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, job TEXT NOT NULL, mint TEXT, creator TEXT,
  fee TEXT, to_floor TEXT, creator_held TEXT, paid TEXT, burned TEXT, sig TEXT UNIQUE, note TEXT
);
