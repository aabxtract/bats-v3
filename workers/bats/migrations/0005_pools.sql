-- Lending pools: one row per token pool (refreshed by the indexer), and loans tagged by source.
CREATE TABLE IF NOT EXISTS pools (
  mint TEXT PRIMARY KEY, pool TEXT NOT NULL, total_shares TEXT NOT NULL, lent TEXT NOT NULL, locked TEXT NOT NULL,
  available TEXT NOT NULL, value TEXT NOT NULL, updated_slot INTEGER NOT NULL
);
ALTER TABLE loans ADD COLUMN kind TEXT NOT NULL DEFAULT 'vault';
