-- Creator payout preference: 1 = pay privately into the creator's Privacy Rings balance.
-- Set only with a signature from the creator's wallet (verified by the worker).
CREATE TABLE IF NOT EXISTS creator_prefs (
  creator TEXT PRIMARY KEY, private INTEGER NOT NULL, updated_at INTEGER NOT NULL, signature TEXT NOT NULL
);
