-- Devnet points campaign: wallets that joined (signed) and their linked Telegram account.
CREATE TABLE IF NOT EXISTS participants (
  wallet TEXT PRIMARY KEY, ref_code TEXT NOT NULL UNIQUE, referrer TEXT, link_code TEXT NOT NULL UNIQUE,
  tg_id INTEGER UNIQUE, tg_user TEXT, joined_at INTEGER NOT NULL, linked_at INTEGER
);
CREATE INDEX IF NOT EXISTS participants_referrer ON participants (referrer);
CREATE INDEX IF NOT EXISTS events_wallet ON events (wallet, block_time);
