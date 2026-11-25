-- Token name/symbol for ticker lookups (bots).
ALTER TABLE vaults ADD COLUMN symbol TEXT;
ALTER TABLE vaults ADD COLUMN name TEXT;
